import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import { listenForMemberProver } from '../src/member-listener.mjs';

test('reports the occupied member port and can retry without touching the existing listener', async (t) => {
  const existing = express();
  existing.get('/status', (_request, response) => response.send('Existing process'));
  const member = express();
  member.get('/status', (_request, response) => response.json({ ready: true }));

  const first = await listenForMemberProver(existing, 0);
  t.after(() => first.close());
  const { address, port } = first.address();
  assert.equal(address, '127.0.0.1');
  await assert.rejects(listenForMemberProver(member, port), {
    code: 'EADDRINUSE',
    message: new RegExp(`port ${port}.*Close the other CyberShield Companion or standalone member prover`, 'i'),
  });
  const status = `http://127.0.0.1:${port}/status`;
  assert.equal(await (await fetch(status)).text(), 'Existing process');

  await new Promise((resolve, reject) => first.close((error) => error ? reject(error) : resolve()));
  const retry = await listenForMemberProver(member, port);
  t.after(() => retry.close());
  assert.deepEqual(await (await fetch(status)).json(), { ready: true });
});
