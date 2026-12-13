import { describe, it, expect, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Ajv2020Module from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import {
  CyberShieldMidnightClient,
  FileSystemZkConfigProvider,
  computeMemberLeafHex,
  computeAdminCommitmentHex,
  hashCanonicalIoc,
} from '../sdk/index.js';

const ADMIN_SECRET = '01'.repeat(32);
const ORG_A_SECRET = 'aa'.repeat(32); // Bank
const ORG_B_SECRET = 'bb'.repeat(32); // Telco
const ORG_C_SECRET = 'cc'.repeat(32); // Hospital
const OUTSIDER_SECRET = 'ff'.repeat(32);

describe('CyberShield Midnight Privacy Layer', () => {
  let client: CyberShieldMidnightClient;

  beforeEach(async () => {
    client = await CyberShieldMidnightClient.create({
      adminSecretHex: ADMIN_SECRET,
      initialMemberSecretsHex: [ORG_A_SECRET, ORG_B_SECRET, ORG_C_SECRET],
      proofServerUrl: process.env.MIDNIGHT_PROOF_SERVER_URL ?? 'http://localhost:6300',
    });
  });

  it('derives deterministic 64-hex SHA-256 hash for canonical IOC', () => {
    const hash = hashCanonicalIoc('example-phishing.com');
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).toBe(createHash('sha256').update('example-phishing.com').digest('hex'));
  });

  it('P0: allows 3 valid consortium orgs to generate and verify ZK threat proofs', async () => {
    const iocA = hashCanonicalIoc('example-phishing.com');
    const iocB = hashCanonicalIoc('malicious-login.net');
    const iocC = hashCanonicalIoc('hospital-lure.org');

    const proofA = await client.generateThreatProof({
      memberSecretHex: ORG_A_SECRET,
      canonicalIocHash: iocA,
      categoryCode: 1,
    });
    const proofB = await client.generateThreatProof({
      memberSecretHex: ORG_B_SECRET,
      canonicalIocHash: iocB,
      categoryCode: 1,
    });
    const proofC = await client.generateThreatProof({
      memberSecretHex: ORG_C_SECRET,
      canonicalIocHash: iocC,
      categoryCode: 2,
    });

    const verifyA = await client.verifyThreatProof({
      ...proofA,
      canonicalIocHash: iocA,
      categoryCode: 1,
    });
    const verifyB = await client.verifyThreatProof({
      ...proofB,
      canonicalIocHash: iocB,
      categoryCode: 1,
    });
    const verifyC = await client.verifyThreatProof({
      ...proofC,
      canonicalIocHash: iocC,
      categoryCode: 2,
    });

    expect(verifyA.verified).toBe(true);
    expect(verifyB.verified).toBe(true);
    expect(verifyC.verified).toBe(true);
    expect(proofA.merkleRoot).toBe(client.getMembersRoot());
    expect(proofA.zkNullifier).toMatch(/^[a-f0-9]{64}$/);
  });

  it('P0: rejects unregistered / outsider member proof', async () => {
    const iocHash = hashCanonicalIoc('outsider-test.com');

    await expect(
      client.generateThreatProof({
        memberSecretHex: OUTSIDER_SECRET,
        canonicalIocHash: iocHash,
        categoryCode: 1,
      })
    ).rejects.toThrow();

    // Even if an attacker crafts a malformed or tampered proof payload, verifyThreatProof rejects it
    const tampered = await client.verifyThreatProof({
      zkProof: 'tampered-invalid-proof',
      zkNullifier: '00'.repeat(32),
      merkleRoot: client.getMembersRoot(),
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });
    expect(tampered.verified).toBe(false);
  });

  it('P0: rejects duplicate submission by the same org for the same canonical IOC', async () => {
    const iocHash = hashCanonicalIoc('duplicate-check.com');

    const proof1 = await client.generateThreatProof({
      memberSecretHex: ORG_A_SECRET,
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });
    const res1 = await client.verifyThreatProof({
      ...proof1,
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });
    expect(res1.verified).toBe(true);

    // Second submission of same IOC by same member must be rejected by zkNullifier check
    const proof2 = await client.generateThreatProof({
      memberSecretHex: ORG_A_SECRET,
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });
    expect(proof2.zkNullifier).toBe(proof1.zkNullifier);

    const res2 = await client.verifyThreatProof({
      ...proof2,
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });
    expect(res2.verified).toBe(false);
    expect(res2.reason).toMatch(/nullifier|duplicate/i);
  });

  it('P0: allows different orgs to corroborate the same canonical IOC with distinct nullifiers', async () => {
    const iocHash = hashCanonicalIoc('shared-campaign.com');

    const proofA = await client.generateThreatProof({
      memberSecretHex: ORG_A_SECRET,
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });
    const proofB = await client.generateThreatProof({
      memberSecretHex: ORG_B_SECRET,
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });

    expect(proofA.zkNullifier).not.toBe(proofB.zkNullifier);

    const resA = await client.verifyThreatProof({
      ...proofA,
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });
    const resB = await client.verifyThreatProof({
      ...proofB,
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });

    expect(resA.verified).toBe(true);
    expect(resB.verified).toBe(true);
  });

  it('P1: revokes a member by updating membersRoot and rejects old credentials', async () => {
    const rootBefore = client.getMembersRoot();
    const epochBefore = client.getActiveEpoch();
    const iocHash = hashCanonicalIoc('post-revocation.com');

    // Generate proof for Org C BEFORE revocation (against old root)
    const oldProofC = await client.generateThreatProof({
      memberSecretHex: ORG_C_SECRET,
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });

    // Admin revokes Org C
    const orgCLeaf = computeMemberLeafHex(ORG_C_SECRET);
    const update = await client.revokeMember(orgCLeaf, ADMIN_SECRET);
    expect(update.merkleRoot).not.toBe(rootBefore);
    expect(update.epoch).toBe(epochBefore + 1n);

    // Org C's old proof against old root is now rejected
    const verifyOld = await client.verifyThreatProof({
      ...oldProofC,
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });
    expect(verifyOld.verified).toBe(false);
    expect(verifyOld.reason).toMatch(/root/i);

    // Org C cannot generate a new proof either
    await expect(
      client.generateThreatProof({
        memberSecretHex: ORG_C_SECRET,
        canonicalIocHash: iocHash,
        categoryCode: 1,
      })
    ).rejects.toThrow();

    // Remaining Org A continues working under new root
    const proofA = await client.generateThreatProof({
      memberSecretHex: ORG_A_SECRET,
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });
    const verifyA = await client.verifyThreatProof({
      ...proofA,
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });
    expect(verifyA.verified).toBe(true);
  });

  it('rejects unauthorized non-admin root updates', async () => {
    const newLeaf = computeMemberLeafHex(OUTSIDER_SECRET);
    await expect(client.addMember(newLeaf, OUTSIDER_SECRET)).rejects.toThrow(/unauthorized|admin/i);
  });

  it('produces submission records compliant with schemas/submission.schema.json', async () => {
    const schemaPath = resolve(__dirname, '../../schemas/submission.schema.json');
    const schema = JSON.parse(readFileSync(schemaPath, 'utf-8'));
    const AjvCtor = (Ajv2020Module as unknown as { default?: typeof Ajv2020Module }).default ?? Ajv2020Module;
    const applyFormats = (addFormatsModule as unknown as { default?: typeof addFormatsModule }).default ?? addFormatsModule;
    const ajv = new (AjvCtor as unknown as new (opts: Record<string, unknown>) => { compile: (s: unknown) => { (d: unknown): boolean; errors: unknown } })({ strict: false });
    (applyFormats as unknown as (a: unknown) => void)(ajv);
    const validate = ajv.compile(schema);

    const iocHash = hashCanonicalIoc('schema-check.com');
    const proof = await client.generateThreatProof({
      memberSecretHex: ORG_A_SECRET,
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });
    const verification = await client.verifyThreatProof({
      ...proof,
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });

    const submissionRecord = client.toSubmissionRecord({
      submissionId: 'sub-001',
      iocHash,
      proofResult: proof,
      verification,
    });

    const isValid = validate(submissionRecord);
    expect(validate.errors).toBeNull();
    expect(isValid).toBe(true);
    expect(submissionRecord.status).toBe('PRIVACY_VERIFIED');
  });

  it('computes admin commitment deterministically', () => {
    const c1 = computeAdminCommitmentHex(ADMIN_SECRET);
    const c2 = computeAdminCommitmentHex(ADMIN_SECRET);
    expect(c1).toBe(c2);
    expect(c1).toMatch(/^[a-f0-9]{64}$/);
  });

  it('loads compiled ZKIR, prover, and verifier artifacts via FileSystemZkConfigProvider', async () => {
    const provider = new FileSystemZkConfigProvider();
    const runtimeVersion = await provider.getArtifactRuntimeVersion();
    const zkConfig = await provider.get('submitThreatProof');
    expect(runtimeVersion).toBe('0.22.0');
    expect(zkConfig.zkir.length).toBeGreaterThan(0);
    expect(zkConfig.proverKey.length).toBeGreaterThan(0);
    expect(zkConfig.verifierKey.length).toBeGreaterThan(0);
  });

  it('generates and verifies a real SNARK proof via local Midnight Proof Server when running', async () => {
    const strictClient = await CyberShieldMidnightClient.create({
      adminSecretHex: ADMIN_SECRET,
      initialMemberSecretsHex: [ORG_A_SECRET, ORG_B_SECRET, ORG_C_SECRET],
      proofServerUrl: process.env.MIDNIGHT_PROOF_SERVER_URL ?? 'http://localhost:6300',
    });

    const isUp = await strictClient.checkProofServerHealth();
    expect(isUp).toBe(true);

    const iocHash = hashCanonicalIoc('live-proof-server-check.com');
    const memberProver = await CyberShieldMidnightClient.create({
      adminSecretHex: '00'.repeat(32),
      initialMemberLeavesHex: [ORG_A_SECRET, ORG_B_SECRET, ORG_C_SECRET].map(computeMemberLeafHex),
      contractAddress: strictClient.getContractAddress(),
      proofServerUrl: process.env.MIDNIGHT_PROOF_SERVER_URL ?? 'http://localhost:6300',
    });
    const proof = await memberProver.generateThreatProof({
      memberSecretHex: ORG_A_SECRET,
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });

    expect(proof.provingMode).toBe('proof-server');
    const decoded = JSON.parse(Buffer.from(proof.zkProof, 'base64').toString('utf8')) as {
      snarkProofBase64?: string;
      provingMode?: string;
    };
    expect(decoded.provingMode).toBe('proof-server');
    expect(decoded.snarkProofBase64).toBeTruthy();
    expect(decoded.snarkProofBase64!.length).toBeGreaterThan(32);

    // Reject forged/invalid SNARK proof bytes via Ledger v9 Proof.deserialize (tested with matching public inputs)
    const forgedPayload = {
      ...decoded,
      snarkProofBase64: Buffer.from('forged-not-a-midnight-snark-proof').toString('base64'),
    };
    const forgedRes = await strictClient.verifyThreatProof({
      zkProof: Buffer.from(JSON.stringify(forgedPayload)).toString('base64'),
      zkNullifier: proof.zkNullifier,
      merkleRoot: proof.merkleRoot,
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });
    expect(forgedRes.verified).toBe(false);
    expect(forgedRes.reason).toMatch(/Proof\.deserialize/i);

    const verified = await strictClient.verifyThreatProof({
      ...proof,
      canonicalIocHash: iocHash,
      categoryCode: 1,
    });
    expect(verified.verified).toBe(true);
  });
});
