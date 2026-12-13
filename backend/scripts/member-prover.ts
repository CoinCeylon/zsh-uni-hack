import { randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { z } from 'zod';
import { CyberShieldMidnightClient, computeMemberLeafHex } from '../../contracts-midnight/dist/sdk/index.js';
import { CATEGORY_TO_CODE } from '../src/adapters/midnight.js';
import { canonicalizeIoc, computeIocHash } from '../src/schemas/canonicalizer.js';
import { threatSubmitSchema } from '../src/schemas/http-schemas.js';

const hex = z.string().regex(/^[a-f0-9]{64}$/i).transform((value) => value.toLowerCase());
const credentialDirectory = process.env.MEMBER_PROVER_HOME ?? join(homedir(), '.local', 'share', 'cybershield');
const credentialPath = join(credentialDirectory, 'member-secret');

function deviceSecret(create: boolean): string | undefined {
  if (create) {
    mkdirSync(credentialDirectory, { recursive: true, mode: 0o700 });
    const directory = lstatSync(credentialDirectory);
    if (!directory.isDirectory() || (directory.mode & 0o077) !== 0) {
      throw new Error('The member credential directory must be private.');
    }
    try {
      writeFileSync(credentialPath, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  try {
    const file = lstatSync(credentialPath);
    if (!file.isFile() || (file.mode & 0o077) !== 0) {
      throw new Error('The member credential must be a private file.');
    }
    return hex.parse(readFileSync(credentialPath, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

const requestSchema = threatSubmitSchema.pick({ type: true, value: true, category: true })
  .extend({ merkleRoot: hex, contractAddress: hex, leaves: z.array(hex).max(16) }).strict();
const configuredOrigin = process.env.MEMBER_PROVER_ORIGIN;
const allowedOrigins = new Set(configuredOrigin
  ? [new URL(configuredOrigin).origin]
  : ['http://localhost:3000', 'http://127.0.0.1:3000']);
const port = z.coerce.number().int().min(1024).max(65535).parse(process.env.MEMBER_PROVER_PORT ?? 6301);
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

app.post('/enrollment', (_req, res) => {
  try {
    const secret = deviceSecret(true);
    if (!secret) throw new Error('Credential unavailable.');
    res.json({ commitment: computeMemberLeafHex(secret) });
  } catch {
    res.status(503).json({ error: 'The member prover could not access its private device credential.' });
  }
});

let proving = false;
app.post('/proof', async (req, res) => {
  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid indicator or Midnight proof configuration.' });
    return;
  }
  if (proving) {
    res.status(429).json({ error: 'The member prover is already generating a proof.' });
    return;
  }

  proving = true;
  try {
    const { type, value, category, merkleRoot, contractAddress, leaves } = parsed.data;
    const secret = deviceSecret(false);
    if (!secret || !leaves.includes(computeMemberLeafHex(secret))) {
      res.status(409).json({ error: 'Set up this device with an approved analyst account before submitting.' });
      return;
    }
    const client = await CyberShieldMidnightClient.create({
      // The submission circuit uses the membership root. No consortium admin credential is needed.
      adminSecretHex: '00'.repeat(32),
      initialMemberLeavesHex: leaves,
      contractAddress,
      proofServerUrl: 'http://127.0.0.1:6300',
    });
    if (client.getMembersRoot() !== merkleRoot) {
      res.status(409).json({ error: 'Refresh your consortium membership data before submitting. The active membership root has changed.' });
      return;
    }
    const result = await client.generateThreatProof({
      memberSecretHex: secret,
      canonicalIocHash: computeIocHash(canonicalizeIoc(value, type)),
      categoryCode: CATEGORY_TO_CODE[category],
    });
    res.json({ proof: result.zkProof });
  } catch {
    res.status(503).json({ error: 'The local Midnight proof server could not generate the proof. Check the indicator and the service on port 6300.' });
  } finally {
    proving = false;
  }
});

app.listen(port, '127.0.0.1', () => {
  console.log('Midnight member prover listening on 127.0.0.1:' + port);
});
