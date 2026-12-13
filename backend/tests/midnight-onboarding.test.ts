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

test('a confirmed Midnight Preview report produces a verified receipt and membership revokes on-chain', {
  skip: process.env.TEST_LIVE_MIDNIGHT !== '1',
  timeout: 480_000,
}, async (t) => {
  const password = randomBytes(24).toString('base64url');
  const config = loadConfig({
    NODE_ENV: 'test', DATABASE_URL: process.env.TEST_PREVIEW_DB ?? 'sqlite::memory:',
    ENABLE_DEMO_AUTH: 'true', ENABLE_DEMO_PROVER: 'true',
    MIDNIGHT_MODE: 'live', MIDNIGHT_PROOF_SERVER_URL: 'http://127.0.0.1:6300',
    MIDNIGHT_CONTRACT_ADDRESS: process.env.MIDNIGHT_CONTRACT_ADDRESS,
    MIDNIGHT_ADMIN_SECRET: process.env.MIDNIGHT_ADMIN_SECRET,
    CARDANO_MODE: process.env.TEST_PREVIEW_CARDANO === '1' ? 'live' : 'mock',
    AI_ENGINE_MODE: process.env.TEST_PREVIEW_AI === '1' ? 'live' : 'mock',
    AI_ENGINE_URL: 'http://127.0.0.1:24800',
    MAX_CARDANO_RETRIES: '12',

    ADMIN_BOOTSTRAP_USERNAME: 'rootadmin', ADMIN_BOOTSTRAP_PASSWORD: password,
    ADMIN_BOOTSTRAP_EMAIL: 'root@example.test',
  });
  const runtime = await createBackendApp(config);
  const server = createServer(runtime.app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await runtime.close();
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
  const analystPassword = randomBytes(24).toString('base64url');
  const active = await request('auth/change-password', { password: analystPassword }, firstLogin.cookie);
  assert.ok(active.cookie);

  assert.equal((await request('account/midnight-enrollment')).status, 401);
  assert.equal((await request('account/midnight-enrollment', undefined, admin.cookie)).status, 403);
  assert.equal((await request('account/midnight-enrollment', undefined, firstLogin.cookie)).status, 401);
  const beforeEnrollment = await request('account/midnight-enrollment', undefined, active.cookie);
  assert.equal(beforeEnrollment.status, 200);
  assert.deepEqual(beforeEnrollment.body, { status: 'available' });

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
  const afterEnrollment = await request('account/midnight-enrollment', undefined, active.cookie);
  assert.equal(afterEnrollment.status, 200);
  assert.deepEqual(afterEnrollment.body, { status: 'enrolled', commitment: credential.commitment });
  const newLogin = await request('auth/login', { username: application.username, password: analystPassword });
  assert.ok(newLogin.cookie);
  assert.deepEqual((await request('account/midnight-enrollment', undefined, newLogin.cookie)).body, { status: 'enrolled', commitment: credential.commitment });
  const otherDevice = { commitment: randomBytes(32).toString('hex') };
  assert.equal((await request('account/midnight-enrollment', otherDevice, active.cookie)).status, 409);
  const membership = await request('midnight/membership');
  assert.equal(membership.status, 200);
  assert.deepEqual(membership.body.leaves, [credential.commitment]);
  const health = await request('health');
  assert.equal(health.body.dependencies.midnight.network, 'preview');
  const event = { type: 'domain', value: `preview-smoke-${randomBytes(6).toString('hex')}[.]example`, category: 'phishing' };
  const detectedAt = new Date().toISOString();
  const proofInput = {
    ...event, preview: { detectedAt, sector: 'Healthcare', techniques: ['T1566'] }, leaves: membership.body.leaves, merkleRoot: membership.body.merkleRoot,
    contractAddress: health.body.dependencies.midnight.contractAddress,
  };
  const started = await device('proof-jobs', proofInput);
  assert.equal(started.status, 202);
  const { id: proofJobId } = await started.json();
  let proofResult;
  let proofStatus;
  for (let attempt = 0; attempt < 160; attempt++) {
    const response = await device('proof-jobs/status', { id: proofJobId });
    proofStatus = response.status;
    proofResult = await response.json();
    if (response.status !== 202) break;
    await delay(500);
  }
  assert.equal(proofStatus, 200, proofResult?.error);
  const accepted = await request('threats/submit', { ...event, detectedAt, sector: 'Healthcare', techniques: ['T1566'], proof: proofResult.proof });
  assert.equal(accepted.status, 202);
  let status;
  for (let attempt = 0; attempt < 180; attempt++) {
    status = (await request('submissions/' + accepted.body.id, undefined, undefined, accepted.body.trackingToken)).body;
    if (['PUBLISHED', 'REJECTED'].includes(status.stage)) break;
    await delay(1000);
  }
  assert.equal(status.stage, 'PUBLISHED', JSON.stringify(status));
  const receipt = await request('receipts/' + encodeURIComponent(status.receiptId), undefined, undefined, accepted.body.trackingToken);
  assert.equal(receipt.status, 200);
  assert.match(receipt.body.txHash, /^[a-f0-9]{64}$/);
  if (process.env.TEST_PREVIEW_CARDANO === '1') {
    assert.equal(receipt.body.demo, undefined);
    assert.match(receipt.body.commitment, /^[a-f0-9]{64}$/);
    console.log('Cardano Preprod receipt:', receipt.body.txHash);
  }
  const replay = await request('threats/submit', { ...event, detectedAt, sector: 'Healthcare', techniques: ['T1566'], proof: proofResult.proof });
  assert.equal(replay.status, 409);
  assert.equal((await request('admin/users/' + application.username + '/revoke', {}, admin.cookie)).status, 200);
  assert.equal((await request('account/me', undefined, active.cookie)).status, 401);
  assert.equal((await request('account/midnight-enrollment', undefined, newLogin.cookie)).status, 401);
  const revoked = await request('midnight/membership');
  assert.deepEqual(revoked.body.leaves, []);
  assert.notEqual(revoked.body.merkleRoot, membership.body.merkleRoot);
  assert.equal((await device('proof', { ...proofInput, leaves: revoked.body.leaves, merkleRoot: revoked.body.merkleRoot })).status, 409);
});
