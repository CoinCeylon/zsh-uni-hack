import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  CardanoError,
  createCardanoClient,
  type AnchorRecord,
  type AnchorTransport,
} from '@cybershield/cardano-settlement';
import { SqliteAnchorStore } from '../src/db/anchor-store.js';
import { openDatabase } from '../src/db/database.js';

function makeRecord(submissionId: string, hexChar: string): AnchorRecord {
  return {
    fingerprint: hexChar.repeat(64),
    salt: '11'.repeat(32),
    commitment: {
      submissionId,
      iocCommitment: '22'.repeat(32),
      category: 'phishing',
      timeWindow: '2026-12-11T08:00:00.000Z',
      timeWindowSeconds: 1796976000,
      zkNullifier: '33'.repeat(32),
    },
    signed: {
      txHash: hexChar.repeat(64),
      cbor: '84a400',
    },
  };
}

test('SqliteAnchorStore persists records durably across DB reopen and enforces single pending slot', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cybershield-anchor-'));
  const dbPath = join(dir, 'test.db');

  try {
    const db1 = openDatabase(dbPath);
    const store1 = new SqliteAnchorStore(db1);

    await store1.save('sub-1', makeRecord('sub-1', 'a'));
    assert.equal(await store1.pendingSubmissionId(), 'sub-1');

    // Second save while sub-1 is pending must fail with CONFLICT
    await assert.rejects(() => store1.save('sub-2', makeRecord('sub-2', 'b')), CardanoError);

    // Duplicate save for same submissionId must also fail
    await assert.rejects(() => store1.save('sub-1', makeRecord('sub-1', 'c')), CardanoError);

    db1.close();

    // Reopen DB to verify restart durability
    const db2 = openDatabase(dbPath);
    const store2 = new SqliteAnchorStore(db2);
    assert.equal(await store2.pendingSubmissionId(), 'sub-1');
    const fetched = await store2.get('sub-1');
    assert.equal(fetched?.signed.txHash, 'a'.repeat(64));

    // Confirming another ID must not release sub-1's pending lock
    await store2.markConfirmed('sub-other');
    assert.equal(await store2.pendingSubmissionId(), 'sub-1');

    await store2.markConfirmed('sub-1');
    assert.equal(await store2.pendingSubmissionId(), undefined);

    // Now sub-2 can be saved
    await store2.save('sub-2', makeRecord('sub-2', 'b'));
    assert.equal(await store2.pendingSubmissionId(), 'sub-2');
    db2.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('SqliteAnchorStore exclusive() serializes concurrent callers and recovers after error', async () => {
  const db = openDatabase(':memory:');
  const store = new SqliteAnchorStore(db);
  const events: string[] = [];

  const first = store
    .exclusive(async () => {
      events.push('1-start');
      await new Promise((r) => setTimeout(r, 20));
      events.push('1-throw');
      throw new Error('boom');
    })
    .catch(() => undefined);

  const second = store.exclusive(async () => {
    events.push('2-run');
    return 'ok';
  });

  await first;
  assert.equal(await second, 'ok');
  assert.deepEqual(events, ['1-start', '1-throw', '2-run']);
  db.close();
});

test('Cardano client retries same signed tx after pending timeout without rebuilding', async () => {
  const db = openDatabase(':memory:');
  const store = new SqliteAnchorStore(db);
  let builds = 0;
  let submits = 0;
  let inspects = 0;

  const transport: AnchorTransport = {
    async build() {
      builds += 1;
      return { txHash: 'd'.repeat(64), cbor: '84a400' };
    },
    async submit() {
      submits += 1;
    },
    async inspect() {
      inspects += 1;
      // First anchor call: inspect before (pending) + inspect after (pending) -> throws CONFIRMATION_TIMEOUT
      // Second anchor call: inspect before -> confirmed!
      if (inspects <= 2) {
        return { status: 'pending' };
      }
      return { status: 'confirmed', anchoredAt: '2026-12-11T08:41:00.000Z' };
    },
    async health() {
      return true;
    },
  };

  const client = createCardanoClient(transport, store);
  const input = {
    submissionId: 'sub-retry-1',
    iocHash: 'e'.repeat(64),
    category: 'phishing' as const,
    zkNullifier: 'f'.repeat(64),
    timestamp: '2026-12-11T08:37:00Z',
  };

  await assert.rejects(
    () => client.anchorCommitmentOnCardano(input),
    (err: unknown) => err instanceof CardanoError && err.retryable
  );
  assert.equal(builds, 1);
  assert.equal(submits, 1);

  const receipt = await client.anchorCommitmentOnCardano(input);
  assert.equal(receipt.txHash, 'd'.repeat(64));
  assert.equal(builds, 1); // Never rebuilt!
  assert.equal(await store.pendingSubmissionId(), undefined);
  assert.equal(await client.verifyAnchoringReceipt(receipt), true);

  db.close();
});
