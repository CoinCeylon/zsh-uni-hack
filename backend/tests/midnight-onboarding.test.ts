import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createBackendApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';

test('an approved analyst generates a real proof locally and loses membership when revoked', {
  skip: process.env.TEST_LIVE_MIDNIGHT !== '1',
  timeout: 120_000,
}, async (t) => {
  const password = randomBytes(24).toString('base64url');
  const config = loadConfig({
    NODE_ENV: 'test', DATABASE_URL: 'sqlite::memory:',
    ENABLE_DEMO_AUTH: 'true', ENABLE_DEMO_PROVER: 'true',
    MIDNIGHT_MODE: 'live', MIDNIGHT_PROOF_SERVER_URL: 'http://127.0.0.1:6300',
    CARDANO_MODE: 'mock', AI_ENGINE_MODE: 'mock',
    ADMIN_BOOTSTRAP_USERNAME: 'rootadmin', ADMIN_BOOTSTRAP_PASSWORD: password,
    ADMIN_BOOTSTRAP_EMAIL: 'root@example.test',
  });
  const runtime = await createBackendApp(config);
  const server = createServer(runtime.app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    runtime.close();
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = 'http://127.0.0.1:' + address.port;
  const credentialDir = mkdtempSync(join(tmpdir(), 'cybershield-prover-'));
  const port = process.env.TEST_LIVE_PROVER_PORT ?? '16301';
  const prover = spawn(process.execPath, ['--import', 'tsx', 'scripts/member-prover.ts'], {
    env: { ...process.env, MEMBER_PROVER_HOME: credentialDir, MEMBER_PROVER_ORIGIN: base, MEMBER_PROVER_PORT: port },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    if (prover.exitCode === null && prover.signalCode === null) {
      const closed = once(prover, 'exit');
      prover.kill();
      await closed;
    }
    rmSync(credentialDir, { recursive: true, force: true });
  });
  const startup = await Promise.race([
    once(prover.stdout, 'data').then(([chunk]) => String(chunk)),
    once(prover, 'exit').then(() => 'prover exited before startup'),
  ]);
  assert.match(startup, /member prover listening/);

  async function request(path: string, body?: object, cookie?: string, token?: string) {
    const response = await fetch(base + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(body && { 'Content-Type': 'application/json' }),
        ...(cookie && { Cookie: cookie }),
        ...(token && { Authorization: 'Bearer ' + token }),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  }

  assert.equal((await request('demo', { role: 'admin' })).status, 404);
  const application = { organization: 'Smoke Hospital', username: 'smoke.analyst', displayName: 'Smoke Analyst', email: 'analyst@example.test', sector: 'Healthcare' };
  const pending = await request('join-requests', application);
  assert.equal(pending.status, 202);
  const admin = await request('auth/login', { username: 'rootadmin', password });
  assert.ok(admin.cookie);
  const approved = await request('admin/join-requests/' + pending.body.id + '/approve', {}, admin.cookie);
  assert.equal(approved.status, 201);
  const firstLogin = await request('auth/login', {
    username: application.username, invitation: approved.body.invitation, password: approved.body.initialPassword,
  });
  assert.ok(firstLogin.cookie);
  const active = await request('auth/change-password', { password: randomBytes(24).toString('base64url') }, firstLogin.cookie);
  assert.ok(active.cookie);

  const device = (path: string, body: object) => fetch('http://127.0.0.1:' + port + '/' + path, {
    method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const localResponse = await device('enrollment', {});
  assert.equal(localResponse.status, 200);
  const credential = await localResponse.json();
  assert.deepEqual(Object.keys(credential), ['commitment']);
  assert.equal(statSync(join(credentialDir, 'member-secret')).mode & 0o777, 0o600);
  assert.deepEqual(await (await device('enrollment', {})).json(), credential);
  assert.equal((await request('account/midnight-enrollment', credential, admin.cookie)).status, 403);
  assert.equal((await request('account/midnight-enrollment', credential, active.cookie)).status, 201);
  assert.equal((await request('account/midnight-enrollment', credential, active.cookie)).status, 200);
  const membership = await request('midnight/membership');
  assert.equal(membership.status, 200);
  assert.deepEqual(membership.body.leaves, [credential.commitment]);
  const health = await request('health');
  const event = { type: 'domain', value: 'onboarding-smoke[.]example', category: 'phishing' };
  const proofInput = {
    ...event, leaves: membership.body.leaves, merkleRoot: membership.body.merkleRoot,
    contractAddress: health.body.dependencies.midnight.contractAddress,
  };
  const proofResponse = await device('proof', proofInput);
  const proofResult = await proofResponse.json();
  assert.equal(proofResponse.status, 200, proofResult.error);
  const accepted = await request('threats/submit', { ...event, detectedAt: new Date().toISOString(), proof: proofResult.proof });
  assert.equal(accepted.status, 202);
  let status;
  for (let attempt = 0; attempt < 100; attempt++) {
    status = (await request('submissions/' + accepted.body.id, undefined, undefined, accepted.body.trackingToken)).body;
    if (['PUBLISHED', 'REJECTED'].includes(status.stage)) break;
    await delay(100);
  }
  assert.equal(status.stage, 'PUBLISHED', JSON.stringify(status));
  assert.equal((await request('admin/users/' + application.username + '/revoke', {}, admin.cookie)).status, 200);
  assert.equal((await request('account/me', undefined, active.cookie)).status, 401);
  const revoked = await request('midnight/membership');
  assert.deepEqual(revoked.body.leaves, []);
  assert.notEqual(revoked.body.merkleRoot, membership.body.merkleRoot);
  assert.equal((await device('proof', { ...proofInput, leaves: revoked.body.leaves, merkleRoot: revoked.body.merkleRoot })).status, 409);
});
