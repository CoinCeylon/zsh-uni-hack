import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('member prover supports both local frontend URLs and protects enrollment from other origins', { timeout: 15_000 }, async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'cybershield-member-test-'));
  const secretPath = join(directory, 'member-secret');
  const port = process.env.TEST_MEMBER_PROVER_PORT ?? '16303';
  const env = { ...process.env, MEMBER_PROVER_HOME: directory, MEMBER_PROVER_PORT: port };
  delete env.MEMBER_PROVER_ORIGIN;
  const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/member-prover.ts'], {
    env, stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
    rmSync(directory, { recursive: true, force: true });
  });
  const started = await Promise.race([
    once(child.stdout, 'data').then(([data]) => String(data)),
    once(child, 'exit').then(() => 'member prover exited'),
  ]);
  assert.match(started, /member prover listening/);
  const endpoint = 'http://127.0.0.1:' + port + '/enrollment';

  for (const origin of ['https://unrelated.example', 'http://localhost:3001', 'null']) {
    const rejected = await fetch(endpoint, { method: 'POST', headers: { Origin: origin } });
    assert.equal(rejected.status, 403);
    assert.equal(rejected.headers.get('access-control-allow-origin'), null);
  }
  assert.equal(existsSync(secretPath), false);
  const status = (origin: string) => fetch(new URL('/status', endpoint), {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{}',
  });
  assert.deepEqual(await (await status('http://localhost:3000')).json(), { ready: true, commitment: null });
  assert.equal(existsSync(secretPath), false);
  assert.equal((await status('https://unrelated.example')).status, 403);

  let originalCommitment: string | undefined;
  for (const origin of ['http://localhost:3000', 'http://127.0.0.1:3000']) {
    const preflight = await fetch(endpoint, {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
        'Access-Control-Request-Private-Network': 'true',
      },
    });
    assert.equal(preflight.status, 204, origin);
    assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
    assert.equal(preflight.headers.get('access-control-allow-private-network'), 'true');
    assert.match(preflight.headers.get('vary') ?? '', /\bOrigin\b/i);

    const enrolled = await fetch(endpoint, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{}',
    });
    assert.equal(enrolled.status, 200);
    assert.equal(enrolled.headers.get('access-control-allow-origin'), origin);
    const body = await enrolled.json();
    assert.deepEqual(Object.keys(body), ['commitment']);
    assert.match(body.commitment, /^[a-f0-9]{64}$/);
    originalCommitment ??= body.commitment;
    assert.equal(body.commitment, originalCommitment);
    assert.deepEqual(await (await status(origin)).json(), { ready: true, commitment: originalCommitment });
  }
  assert.equal(statSync(secretPath).mode & 0o777, 0o600);
});
