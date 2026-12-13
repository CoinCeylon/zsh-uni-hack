import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readTracking, saveTracking } from '../lib/submission-tracking.ts';

function browserStorage() {
  const entries = new Map();
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
  };
}

test('submission receipts survive a new session and stay scoped to the signed-in analyst', () => {
  const storage = browserStorage();
  const first = { id: 'sub-1', trackingToken: 'token-1' };
  const second = { id: 'sub-2', trackingToken: 'token-2' };
  saveTracking(storage, 'analyst.a', first, []);
  saveTracking(storage, 'analyst.b', second, []);

  assert.deepEqual(readTracking(storage, 'analyst.a'), [first]);
  assert.deepEqual(readTracking(storage, 'analyst.b'), [second]);
  assert.deepEqual(readTracking(storage, 'analyst.c'), []);
});

test('saving merges existing receipts and keeps one copy per submission', () => {
  const storage = browserStorage();
  const first = { id: 'sub-1', trackingToken: 'token-1' };
  const second = { id: 'sub-2', trackingToken: 'token-2' };
  saveTracking(storage, 'analyst.a', first, []);
  saveTracking(storage, 'analyst.a', second, []);
  assert.deepEqual(saveTracking(storage, 'analyst.a', first, []), [first, second]);
});

test('blocked browser storage preserves the receipt in memory for the current session', () => {
  const blocked = {
    getItem() { throw new DOMException('Blocked', 'SecurityError'); },
    setItem() { throw new DOMException('Blocked', 'SecurityError'); },
  };
  const receipt = { id: 'sub-1', trackingToken: 'token-1' };
  assert.deepEqual(readTracking(blocked, 'analyst.a'), []);
  assert.deepEqual(saveTracking(blocked, 'analyst.a', receipt, []), [receipt]);
});
