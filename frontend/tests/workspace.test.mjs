import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { test } from 'node:test';

const base = process.env.TEST_BASE_URL ?? 'http://localhost:3000';
async function request(path, { body, cookie, headers, method } = {}) {
  return fetch(base + '/api/' + path, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: { ...(body && { 'Content-Type': 'application/json' }), ...(cookie && { Cookie: cookie }), ...headers },
    body: body && JSON.stringify(body),
  });
}
async function demo(role) {
  const response = await request('demo', { body: { role } });
  assert.equal(response.status, 200);
  return response.headers.get('set-cookie').split(';')[0];
}

test('the companion manifest exposes only platform-specific download paths', async () => {
  const response = await request('companion');
  assert.equal(response.status, 200);
  const manifest = await response.json();
  const extensions = {
    'linux-x64': '\\.AppImage',
    'windows-x64': '\\.exe',
    'macos-arm64': '-arm64\\.dmg',
    'macos-x64': '-x64\\.dmg',
  };
  for (const [platform, path] of Object.entries(manifest.downloads)) {
    assert.ok(Object.hasOwn(extensions, platform));
    assert.equal(path, '/api/companion?download=' + platform);
    const installer = await fetch(base + path, { method: 'HEAD', redirect: 'manual' });
    if (installer.status === 302) {
      assert.equal(new URL(installer.headers.get('location')).protocol, 'https:');
    } else {
      assert.equal(installer.status, 200);
      assert.match(installer.headers.get('content-disposition'), new RegExp(extensions[platform] + '"$'));
    }
  }
  assert.equal((await request('companion?download=unsupported')).status, 404);
});

test('the web app advertises and serves the built Windows installer', {
  skip: !process.env.TEST_WINDOWS_INSTALLER_FILE,
}, async () => {
  const installer = process.env.TEST_WINDOWS_INSTALLER_FILE;
  const path = 'companion?download=windows-x64';
  const manifest = await (await request('companion')).json();
  assert.equal(manifest.downloads['windows-x64'], '/api/' + path);
  const head = await request(path, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-disposition'), `attachment; filename="${basename(installer)}"`);

  const download = await request(path);
  assert.equal(download.status, 200);
  const expected = createHash('sha256');
  for await (const bytes of createReadStream(installer)) expected.update(bytes);
  const actual = createHash('sha256');
  let size = 0;
  for await (const bytes of download.body) {
    actual.update(bytes);
    size += bytes.length;
  }
  assert.equal(size, (await stat(installer)).size);
  assert.equal(actual.digest('hex'), expected.digest('hex'));
});

test('session and admin records are scoped at the service boundary', async () => {
  assert.equal((await request('account/me')).status, 401);
  const analyst = await demo('analyst');
  assert.equal((await request('threats/feed', { cookie: analyst })).status, 403);
  assert.equal((await request('admin/activity', { cookie: analyst })).status, 403);
  const warnings = await (await request('warnings', { cookie: analyst })).json();
  assert.ok(warnings.every(({ sector }) => ['Healthcare', 'All sectors'].includes(sector)));
  const admin = await demo('admin');
  assert.equal((await request('threats/feed', { cookie: admin })).status, 200);
});

test('browser requests accept the public host and reject foreign origins', async () => {
  const ownOrigin = new URL(base).origin;
  const input = { role: 'analyst' };
  assert.equal((await request('demo', { body: input, headers: { Origin: ownOrigin, 'Sec-Fetch-Site': 'same-origin' } })).status, 200);
  assert.equal((await request('demo', { body: input, headers: { Origin: 'https://example.test', 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
});

test('proof-only intake returns an anonymous status capability', async () => {
  const indicator = { type: 'domain', value: 'test[.]example', category: 'phishing', detectedAt: new Date().toISOString() };
  assert.equal((await request('threats/submit', { body: indicator })).status, 400);
  const proof = 'mock:' + crypto.randomUUID();
  assert.equal((await request('threats/submit', { body: { ...indicator, proof, orgName: 'Bank A' } })).status, 400);
  const response = await request('threats/submit', { body: { ...indicator, proof } });
  assert.equal(response.status, 202);
  const { id, trackingToken } = await response.json();
  assert.equal((await request('submissions/' + id)).status, 401);
  const status = await request('submissions/' + id, { headers: { Authorization: 'Bearer ' + trackingToken } });
  assert.equal(status.status, 200);
  assert.ok(!Object.hasOwn(await status.json(), 'proof'));
  assert.equal((await request('threats/submit', { body: { ...indicator, proof } })).status, 409);
});

test('only admins can issue an invitation and first login requires a password change', async () => {
  const username = 'test-' + crypto.randomUUID().slice(0, 8);
  const body = { username, displayName: 'Test analyst', email: username + '@example.test', sector: 'Healthcare', role: 'analyst' };
  assert.equal((await request('auth/register', { body, cookie: await demo('analyst') })).status, 403);
  const result = await request('auth/register', { body, cookie: await demo('admin') });
  assert.equal(result.status, 201);
  const { invitation, initialPassword } = await result.json();
  const login = await request('auth/login', { body: { username, password: initialPassword, invitation } });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await request('warnings', { cookie })).status, 403);
  const changed = await request('auth/change-password', { cookie, body: { password: 'New-test-password-123!' } });
  assert.equal(changed.status, 200);
  assert.equal((await request('warnings', { cookie })).status, 401);
  assert.equal((await request('warnings', { cookie: changed.headers.get('set-cookie').split(';')[0] })).status, 200);
});

test('two anonymous indicators can publish a sector warning with graph evidence', { timeout: 15000 }, async () => {
  const analyst = await demo('analyst');
  const admin = await demo('admin');
  const input = { type: 'domain', category: 'credential_stuffing', sector: 'Healthcare', detectedAt: new Date().toISOString() };
  const suffix = crypto.randomUUID();
  for (const value of ['bank-', 'telco-']) {
    const response = await request('threats/submit', { body: { ...input, value: value + suffix + '[.]example', proof: 'mock:' + crypto.randomUUID() } });
    assert.equal(response.status, 202);
  }
  let warning;
  for (let attempt = 0; attempt < 30 && !warning; attempt += 1) {
    const response = await request('warnings', { cookie: analyst });
    assert.equal(response.status, 200);
    warning = (await response.json()).find(({ title }) => title.includes('credential stuffing'));
    if (!warning) await new Promise((resolve) => setTimeout(resolve, 400));
  }
  assert.ok(warning);
  const graphResponse = await request('campaigns/' + warning.campaignId, { cookie: analyst });
  assert.equal(graphResponse.status, 200);
  const campaign = await graphResponse.json();
  assert.ok(campaign.graph.edges.some((edge) => campaign.evidence.some((item) => item.id === edge.evidenceId)));
  assert.equal((await request('receipts/' + warning.receiptId, { cookie: analyst })).status, 200);
  const audit = await (await request('admin/activity', { cookie: admin })).json();
  assert.ok(audit.some((item) => item.kind === 'Warning' && item.reference === warning.id));
});

test('campaign detail supplies scoped proof and transaction evidence', async () => {
  const headers = { cookie: await demo('analyst') };
  assert.equal((await request('campaigns/cmp-16', headers)).status, 404);
  const payload = await (await request('campaigns/cmp-24', headers)).json();
  assert.equal(payload.zkVerified, true);
  assert.equal(payload.transactions.length, 1);
  assert.match(payload.transactions[0].txHash, /^[a-f0-9]{64}$/);
  assert.equal(payload.transactions[0].demo, true);
  assert.ok(payload.graph.edges.every((edge) => payload.evidence.some((item) => item.id === edge.evidenceId)));
  const unrelated = await (await request('campaigns/cmp-19', headers)).json();
  assert.equal(unrelated.zkVerified, undefined);
  assert.equal(unrelated.transactions, undefined);
});

test('the consortium access workflow approves analysts and revokes their sessions', async () => {
  const username = 'join-' + crypto.randomUUID().slice(0, 8);
  const applicant = { organization: 'Example Hospital', username, displayName: 'Example Analyst', email: username + '@example.test', sector: 'Healthcare' };
  assert.equal((await request('join-requests', { body: { ...applicant, role: 'admin' } })).status, 400);
  const response = await request('join-requests', { body: applicant });
  assert.equal(response.status, 202);
  const { id } = await response.json();

  const analyst = await demo('analyst');
  const admin = await demo('admin');
  const approval = 'admin/join-requests/' + id + '/approve';
  assert.equal((await request(approval, { cookie: analyst, body: {} })).status, 403);
  const requests = await (await request('admin/join-requests', { cookie: admin })).json();
  assert.ok(requests.some((item) => item.id === id));
  const approved = await request(approval, { cookie: admin, body: {} });
  assert.equal(approved.status, 201);
  const { invitation, initialPassword } = await approved.json();
  const signedIn = await request('auth/login', { body: { username, invitation, password: initialPassword } });
  assert.equal(signedIn.status, 200);
  const session = signedIn.headers.get('set-cookie').split(';')[0];
  const users = await (await request('admin/users', { cookie: admin })).json();
  assert.equal(users.find((user) => user.username === username)?.role, 'analyst');
  assert.equal((await request('admin/users/' + username + '/revoke', { cookie: admin, body: {} })).status, 200);
  assert.equal((await request('account/me', { cookie: session })).status, 401);
});
