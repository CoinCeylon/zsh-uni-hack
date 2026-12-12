import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStageSchemaValidator, SchemaValidationError } from '../src/schemas/schema-validator.js';

const validator = createStageSchemaValidator();

test('validates compliant records across all 5 shared JSON schemas', () => {
  const hashA = 'a'.repeat(64);
  const hashB = 'b'.repeat(64);
  const hashC = 'c'.repeat(64);

  const ioc = validator.assertIoc({
    iocHash: hashA,
    iocType: 'domain',
    canonicalValue: 'phish[.]example',
    category: 'phishing',
    targetSector: 'banking',
    mitreTechniques: ['T1566'],
    confidenceState: 'corroborated',
    corroborationCount: 2,
    timestamp: '2026-12-11T08:00:00.000Z',
  });
  assert.equal(ioc.iocHash, hashA);

  const submission = validator.assertSubmission({
    submissionId: 'sub-001',
    iocHash: hashA,
    zkProof: 'proof-data',
    zkNullifier: hashB,
    merkleRoot: hashC,
    verified: true,
    status: 'PRIVACY_VERIFIED',
    submittedAt: '2026-12-11T08:05:00.000Z',
  });
  assert.equal(submission.status, 'PRIVACY_VERIFIED');

  const receipt = validator.assertReceipt({
    receiptId: `${hashC}:${hashB}`,
    submissionId: 'sub-001',
    iocCommitment: hashB,
    category: 'phishing',
    timeWindow: '2026-12-11T08:00:00.000Z',
    zkNullifier: hashB,
    txHash: hashC,
    explorerUrl: `https://preprod.cardanoscan.io/transaction/${hashC}`,
    anchoredAt: '2026-12-11T08:06:00.000Z',
  });
  assert.equal(receipt.txHash, hashC);

  const campaign = validator.assertCampaign({
    campaignId: 'cmp-001',
    name: 'Phishing-CMP-001',
    primaryCategory: 'phishing',
    confidenceScore: 0.9,
    gnnExperimentalScore: 90,
    confidenceState: 'corroborated',
    status: 'active',
    firstSeen: '2026-12-11T08:00:00.000Z',
    lastSeen: '2026-12-11T08:05:00.000Z',
    iocHashes: [hashA],
    evidence: [{ relation: 'shared_ip', summary: 'Shared IP 198.51.100.77', weight: 0.85 }],
  });
  assert.equal(campaign.campaignId, 'cmp-001');

  const warning = validator.assertWarning({
    warningId: 'warn-001',
    campaignId: 'cmp-001',
    severity: 'high',
    confidenceState: 'corroborated',
    targetSector: 'banking',
    title: 'Phishing warning',
    summary: 'Correlated phishing infrastructure',
    iocHashes: [hashA],
    recommendedMitigations: ['Block domain at DNS'],
    cardanoTxHashes: [hashC],
    zkVerified: true,
    issuedAt: '2026-12-11T08:07:00.000Z',
  });
  assert.equal(warning.warningId, 'warn-001');
});

test('rejects invalid payloads and unknown properties', () => {
  assert.throws(
    () =>
      validator.assertIoc({
        iocHash: 'short',
        iocType: 'domain',
        category: 'phishing',
        timestamp: '2026-12-11T08:00:00.000Z',
        extraField: true,
      }),
    SchemaValidationError
  );
  assert.throws(
    () =>
      validator.assertWarning({
        warningId: 'w1',
        campaignId: 'c1',
        severity: 'extreme',
      }),
    SchemaValidationError
  );
});
