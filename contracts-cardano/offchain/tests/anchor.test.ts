import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCardanoClient, MemoryAnchorStore, type AnchorTransport } from '../src/anchor.js';
import type { AnchorCommitmentInput } from '../src/types.js';

const input: AnchorCommitmentInput = {
  submissionId: 'submission-1', iocHash: 'a'.repeat(64), category: 'phishing',
  zkNullifier: 'b'.repeat(64), timestamp: '2026-12-11T08:37:00Z',
};
const hash = 'c'.repeat(64);
function harness() {
  let prepared = 0, submitted = 0, confirmed = false, fail = false;
  const attempts = new Set<string>();
  const transport: AnchorTransport = {
    async build() { prepared++; return { txHash: prepared === 1 ? hash : 'd'.repeat(64), cbor: '00' }; },
    async submit(signed) { submitted++; attempts.add(signed.txHash); if (fail) throw new Error('provider down'); },
    async inspect(txHash) { return confirmed && attempts.has(txHash) ? { status: 'confirmed', anchoredAt: '2026-12-11T08:40:00Z' } : { status: 'pending' }; },
    async health() { return true; },
  };
  const store = new MemoryAnchorStore();
  return { store, transport, counts: () => [prepared, submitted], confirm: () => { confirmed = true; }, fail: () => { fail = true; } };
}
test('persists signed transaction before submission and reuses it on retry', async () => {
  const h = harness();
  const client = createCardanoClient(h.transport, h.store);
  await assert.rejects(client.anchorCommitmentOnCardano(input), /pending/i);
  assert.equal((await h.store.get(input.submissionId))?.signed.txHash, hash);
  h.confirm();
  const receipt = await client.anchorCommitmentOnCardano(input);
  assert.equal(receipt.txHash, hash);
  assert.deepEqual(h.counts(), [1, 1]);
  assert.equal((await client.anchorCommitmentOnCardano(input)).receiptId, receipt.receiptId);
});
test('ambiguous provider failure never creates a second transaction', async () => {
  const h = harness(); h.fail();
  const first = createCardanoClient(h.transport, h.store);
  await assert.rejects(first.anchorCommitmentOnCardano(input), /pending/i);
  h.confirm();
  const restarted = createCardanoClient(h.transport, h.store);
  await restarted.anchorCommitmentOnCardano(input);
  assert.deepEqual(h.counts(), [1, 1]);
});
test('same submission ID with different input is rejected', async () => {
  const h = harness(); const client = createCardanoClient(h.transport, h.store);
  await assert.rejects(client.anchorCommitmentOnCardano(input), /pending/i);
  await assert.rejects(client.anchorCommitmentOnCardano({...input, category: 'malware'}), /conflict/i);
  assert.deepEqual(h.counts(), [1, 1]);
});
test('parallel identical submissions do not build twice', async () => {
  const h = harness(); const client = createCardanoClient(h.transport, h.store);
  await Promise.allSettled([client.anchorCommitmentOnCardano(input), client.anchorCommitmentOnCardano(input)]);
  assert.equal(h.counts()[0], 1);
});
test('prevents a different submission from selecting wallet inputs while an anchor is pending', async () => {
  const h = harness(); const client = createCardanoClient(h.transport, h.store);
  await assert.rejects(client.anchorCommitmentOnCardano(input), /pending/i);
  const next = {...input, submissionId:'submission-2'};
  await assert.rejects(client.anchorCommitmentOnCardano(next), /pending/i);
  assert.equal(h.counts()[0], 1);
  h.confirm();
  const receipt = await client.anchorCommitmentOnCardano(input);
  assert.equal(await client.verifyAnchoringReceipt(receipt), true);
  assert.equal((await client.getTransactionStatus(input.submissionId)).status, 'confirmed');
  assert.equal(await client.checkCardanoHealth(), true);
  await assert.rejects(client.getTransactionStatus('unknown'), /unknown/i);
  await client.anchorCommitmentOnCardano(next);
  assert.equal(h.counts()[0], 2);
});
test('confirmation polling releases pending wallet slot and verifies receipt identity', async () => {
  const h = harness(); const client = createCardanoClient(h.transport, h.store);
  await assert.rejects(client.anchorCommitmentOnCardano(input), /pending/i);
  h.confirm();
  assert.equal((await client.getTransactionStatus(input.submissionId)).status, 'confirmed');
  assert.equal(await h.store.pendingSubmissionId(), undefined);
  const receipt = await client.anchorCommitmentOnCardano(input);
  assert.equal(await client.verifyAnchoringReceipt({...receipt, receiptId:'forged'}), false);
});
test('store is durable before broadcast and same signed bytes are reused after timeout', async () => {
  const store = new MemoryAnchorStore(); const broadcasts: string[] = [];
  const transport: AnchorTransport = {
    async build() { return { txHash: hash, cbor: 'aabb' }; },
    async submit(signed) {
      const stored = await store.get(input.submissionId);
      assert.deepEqual(stored?.signed, signed);
      broadcasts.push(signed.cbor);
    },
    async inspect() { return { status: 'pending' }; },
    async health() { return true; },
  };
  const client = createCardanoClient(transport, store);
  await assert.rejects(client.anchorCommitmentOnCardano(input), /pending/i);
  await assert.rejects(client.anchorCommitmentOnCardano(input), /pending/i);
  assert.deepEqual(broadcasts, ['aabb', 'aabb']);
});
