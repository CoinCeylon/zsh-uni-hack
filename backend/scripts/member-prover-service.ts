import { randomBytes, randomUUID } from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { CyberShieldMidnightClient, computeMemberLeafHex, computePreviewReportCommitment, provePreviewReport } from '../../contracts-midnight/dist/sdk/index.js';
import { CATEGORY_TO_CODE } from '../src/schemas/category-codes.js';
import { canonicalizeIoc, computeIocHash } from '../src/schemas/canonicalizer.js';
import { threatSubmitSchema } from '../src/schemas/http-schemas.js';

const hex = z.string().regex(/^[a-f0-9]{64}$/i).transform((value) => value.toLowerCase());
const requestSchema = threatSubmitSchema.pick({ type: true, value: true, category: true })
  .extend({
    merkleRoot: hex, contractAddress: hex, leaves: z.array(hex).max(16),
    preview: threatSubmitSchema.pick({ detectedAt: true, sector: true, techniques: true }).strict().optional(),
  }).strict();
export function memberProverOrigins(configuredOrigin?: string): Set<string> {
  return new Set(configuredOrigin
    ? [new URL(configuredOrigin).origin]
    : ['http://localhost:3000', 'http://127.0.0.1:3000']);
}

interface MemberProverOptions {
  port: number;
  allowedOrigins: Set<string>;
  deviceSecret: (create: boolean) => string | undefined | Promise<string | undefined>;
  proofServerUrl?: string;
  withProofServer?: <T>(operation: () => Promise<T>) => Promise<T>;
}

export function createMemberProver({
  port, allowedOrigins, deviceSecret, proofServerUrl = 'http://127.0.0.1:6300', withProofServer,
}: MemberProverOptions) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.vary('Origin');
    const origin = req.get('Origin');
    if (req.get('Host') !== '127.0.0.1:' + port || !origin || !allowedOrigins.has(origin)) {
      res.status(403).json({ error: 'This origin is not allowed to use the member prover.' });
      return;
    }
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    if (req.get('Access-Control-Request-Private-Network') === 'true') {
      res.set('Access-Control-Allow-Private-Network', 'true');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json({ limit: '4kb' }));

  app.post('/status', async (_req, res) => {
    try {
      const secret = await deviceSecret(false);
      res.json({ ready: true, commitment: secret ? computeMemberLeafHex(secret) : null });
    } catch {
      res.status(503).json({ error: 'The companion could not unlock its local credential.' });
    }
  });

  app.post('/enrollment', async (_req, res) => {
    try {
      const secret = await deviceSecret(true);
      if (!secret) throw new Error('Credential unavailable.');
      res.json({ commitment: computeMemberLeafHex(secret) });
    } catch {
      res.status(503).json({ error: 'The member prover could not access its private device credential.' });
    }
  });

  type ProofResponse = { status: number; body: { proof: string } | { error: string } };
  type ProofJob = { expiresAt: number; result?: ProofResponse };
  const jobs = new Map<string, ProofJob>();
  const jobLifetime = 180_000;

  let proving = false;
  async function generate(input: z.infer<typeof requestSchema>): Promise<ProofResponse> {
    proving = true;
    try {
      const { type, value, category, merkleRoot, contractAddress, leaves } = input;
      const secret = await deviceSecret(false);
      if (!secret || !leaves.includes(computeMemberLeafHex(secret))) {
        return { status: 409, body: { error: 'Set up this device with an approved analyst account before submitting.' } };
      }
      const canonicalIocHash = computeIocHash(canonicalizeIoc(value, type));
      if (input.preview) {
        const report = input.preview;
        const salt = randomBytes(32).toString('hex');
        const reportCommitment = computePreviewReportCommitment({
          indicatorType: type, category, timestamp: report.detectedAt, sector: report.sector ?? '',
          techniques: report.techniques ?? [],
        }, salt);
        const prove = () => provePreviewReport({
          contractAddress, memberSecretHex: secret, leaves, canonicalIocHash, reportCommitment, proofServerUrl,
        });
        const result = await (withProofServer ? withProofServer(prove) : prove());
        const proof = Buffer.from(JSON.stringify({ version: 'cybershield-preview-v1', ...result, salt })).toString('base64');
        return { status: 200, body: { proof } };
      }
      const client = await CyberShieldMidnightClient.create({
        // The submission circuit uses the membership root. No consortium admin credential is needed.
        adminSecretHex: '00'.repeat(32),
        initialMemberLeavesHex: leaves,
        contractAddress,
        proofServerUrl,
      });
      if (client.getMembersRoot() !== merkleRoot) {
        return { status: 409, body: { error: 'Refresh your consortium membership data before submitting. The active membership root has changed.' } };
      }
      const prove = () => client.generateThreatProof({
        memberSecretHex: secret,
        canonicalIocHash,
        categoryCode: CATEGORY_TO_CODE[category],
      });
      const result = await (withProofServer ? withProofServer(prove) : prove());
      return { status: 200, body: { proof: result.zkProof } };
    } catch (cause) {
      const error = cause instanceof Error && cause.name === 'ProofServerError'
        ? cause.message
        : 'The local Midnight proof server could not generate the proof. Check the indicator and the service on port 6300.';
      return { status: 503, body: { error } };
    } finally {
      proving = false;
    }
  }

  app.post(['/proof', '/proof-jobs'], async (req, res) => {
    const parsed = requestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid indicator or Midnight proof configuration.' });
    if (proving) return res.status(429).json({ error: 'The member prover is already generating a proof.' });

    if (req.path === '/proof') {
      const result = await generate(parsed.data);
      return res.status(result.status).json(result.body);
    }

    for (const [id, job] of jobs) {
      if (job.expiresAt <= Date.now() || jobs.size >= 8) jobs.delete(id);
    }
    const id = randomUUID();
    const job: ProofJob = { expiresAt: Date.now() + jobLifetime };
    jobs.set(id, job);
    void generate(parsed.data).then((result) => {
      job.result = result;
      job.expiresAt = Date.now() + jobLifetime;
      const expiry = setTimeout(() => jobs.delete(id), jobLifetime);
      expiry.unref();
    });
    return res.status(202).json({ id });
  });

  app.post('/proof-jobs/status', (req, res) => {
    const id = z.string().uuid().safeParse(req.body?.id);
    const job = id.success ? jobs.get(id.data) : undefined;
    if (!job || job.expiresAt <= Date.now()) return res.status(404).json({ error: 'The local proof request expired.' });
    if (!job.result) return res.status(202).json({ pending: true });
    return res.status(job.result.status).json(job.result.body);
  });
  return app;
}
