import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LocalProverConnectionError, waitForLocalProof } from '../lib/local-proof-job.ts';

test('retries a transient status timeout for the same proof job', async () => {
  const calls = [];
  const results = [new LocalProverConnectionError('Timed out'), { pending: true }, { proof: 'proof-result' }];
  const result = await waitForLocalProof('job-1', async (id) => {
    calls.push(id);
    const next = results.shift();
    if (next instanceof Error) throw next;
    return next;
  }, { intervalMs: 1, timeoutMs: 3000 });

  assert.equal(result, 'proof-result');
  assert.deepEqual(calls, ['job-1', 'job-1', 'job-1']);
});

test('surfaces a companion rejection without retrying it', async () => {
  let calls = 0;
  await assert.rejects(waitForLocalProof('job-1', async () => {
    calls++;
    throw new Error('The proof server could not start.');
  }, { intervalMs: 1, timeoutMs: 3000 }), /could not start/);
  assert.equal(calls, 1);
});
