import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { after, before, test } from 'node:test';
import { createBackendApp, type BackendRuntime } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';

let runtime: BackendRuntime;
let server: Server;
let baseUrl: string;

async function apiFetch(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    headers?: Record<string, string>;
  } = {}
) {
  return fetch(`${baseUrl}/api/${path}`, {
    method: options.method ?? (options.body ? 'POST' : 'GET'),
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.cookie ? { Cookie: options.cookie } : {}),
      ...options.headers,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
}

before(async () => {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'sqlite::memory:',
    MIDNIGHT_MODE: 'mock',
    CARDANO_MODE: 'mock',
    AI_ENGINE_MODE: 'mock',
    ENABLE_DEMO_AUTH: 'true',
    ENABLE_DEMO_PROVER: 'true',
    ADMIN_BOOTSTRAP_USERNAME: 'rootadmin',
    ADMIN_BOOTSTRAP_PASSWORD: 'Bootstrap-Admin-Password-123!',
    ADMIN_BOOTSTRAP_EMAIL: 'root@cybershield.test',
    RATE_LIMIT_MAX_AUTH: '500',
    RATE_LIMIT_MAX_SUBMIT: '500',
  });
  runtime = await createBackendApp(config);
  server = createServer(runtime.app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  runtime.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test('bootstrap admin login, invitation registration, first-login rotation, and profile update', async () => {
  assert.equal((await apiFetch('account/me')).status, 401);

  const adminLogin = await apiFetch('auth/login', {
    body: { username: 'rootadmin', password: 'Bootstrap-Admin-Password-123!' },
  });
  assert.equal(adminLogin.status, 200);
  const adminCookie = adminLogin.headers.get('set-cookie')!.split(';')[0]!;
  assert.equal((await apiFetch('account/me', { cookie: adminCookie })).status, 200);

  // Register a new Healthcare analyst
  const regPayload = {
    username: 'analyst.alice',
    displayName: 'Alice Analyst',
    email: 'alice@hospital.test',
    role: 'analyst',
    sector: 'Healthcare',
  };
  const regRes = await apiFetch('auth/register', { body: regPayload, cookie: adminCookie });
  assert.equal(regRes.status, 201);
  const { invitation, initialPassword } = (await regRes.json()) as {
    invitation: string;
    initialPassword: string;
  };

  // Duplicate username returns 409
  assert.equal(
    (await apiFetch('admin/invitations', { body: regPayload, cookie: adminCookie })).status,
    409
  );

  // First login without invitation fails 401
  assert.equal(
    (
      await apiFetch('auth/login', {
        body: { username: 'analyst.alice', password: initialPassword },
      })
    ).status,
    401
  );

  // First login with invitation succeeds, but workspace routes are blocked (403) until password change
  const firstLogin = await apiFetch('auth/login', {
    body: { username: 'analyst.alice', password: initialPassword, invitation },
  });
  assert.equal(firstLogin.status, 200);
  const firstAccount = (await firstLogin.json()) as { firstLogin?: boolean };
  assert.equal(firstAccount.firstLogin, true);
  const firstCookie = firstLogin.headers.get('set-cookie')!.split(';')[0]!;

  assert.equal((await apiFetch('warnings', { cookie: firstCookie })).status, 403);
  assert.equal(
    (await apiFetch('auth/change-password', { cookie: firstCookie, body: { password: 'short' } }))
      .status,
    400
  );

  const rotated = await apiFetch('auth/change-password', {
    cookie: firstCookie,
    body: { password: 'Strong-New-Password-2026!' },
  });
  assert.equal(rotated.status, 200);
  const activeCookie = rotated.headers.get('set-cookie')!.split(';')[0]!;

  // Old cookie invalidated
  assert.equal((await apiFetch('warnings', { cookie: firstCookie })).status, 401);
  assert.equal((await apiFetch('warnings', { cookie: activeCookie })).status, 200);

  // Subsequent change-password returns 409
  assert.equal(
    (
      await apiFetch('auth/change-password', {
        cookie: activeCookie,
        body: { password: 'Another-Strong-Password-2026!' },
      })
    ).status,
    409
  );

  // Analyst cannot access admin routes or register users
  assert.equal((await apiFetch('threats/feed', { cookie: activeCookie })).status, 403);
  assert.equal(
    (await apiFetch('auth/register', { body: regPayload, cookie: activeCookie })).status,
    403
  );

  // Analyst can update allowed profile fields, but extra fields fail
  assert.equal(
    (
      await apiFetch('account/me', {
        method: 'PATCH',
        cookie: activeCookie,
        body: { displayName: 'Alice Updated', email: 'alice2@hospital.test', role: 'admin' },
      })
    ).status,
    400
  );
  const patched = await apiFetch('account/me', {
    method: 'PATCH',
    cookie: activeCookie,
    body: { displayName: 'Alice Updated', email: 'alice2@hospital.test' },
  });
  assert.equal(patched.status, 200);
  assert.equal(((await patched.json()) as { displayName: string }).displayName, 'Alice Updated');

  // Logout works and clears session
  assert.equal((await apiFetch('auth/logout', { body: {}, cookie: activeCookie })).status, 200);
  assert.equal((await apiFetch('account/me', { cookie: activeCookie })).status, 401);
});

test('CSRF origin checks reject cross-origin writes and accept same-origin writes', async () => {
  const cross = await apiFetch('demo', {
    body: { role: 'analyst' },
    headers: { Origin: 'https://attacker.example', 'Sec-Fetch-Site': 'cross-site' },
  });
  assert.equal(cross.status, 403);

  const same = await apiFetch('demo', {
    body: { role: 'analyst' },
    headers: { Origin: baseUrl, 'Sec-Fetch-Site': 'same-origin' },
  });
  assert.equal(same.status, 200);
});

test('join requests stay pending until approved and revoking an analyst blocks sign-in', async () => {
  const applicant = { organization: 'Example Hospital', username: 'join.hospital', displayName: 'Test Analyst', email: 'join@example.test', sector: 'Healthcare' };
  const pending = await apiFetch('join-requests', { body: applicant });
  assert.equal(pending.status, 202);
  const { id } = await pending.json();
  assert.equal((await apiFetch('admin/users')).status, 401);

  const admin = await apiFetch('auth/login', { body: { username: 'rootadmin', password: 'Bootstrap-Admin-Password-123!' } });
  const cookie = admin.headers.get('set-cookie')!.split(';')[0]!;
  assert.equal((await apiFetch('auth/register', { cookie, body: {...applicant, organization: undefined, role: 'admin'} })).status, 400);
  const approved = await apiFetch(`admin/join-requests/${id}/approve`, { cookie, body: {} });
  assert.equal(approved.status, 201);
  const { invitation, initialPassword } = await approved.json();
  const login = await apiFetch('auth/login', {body: { username: applicant.username, invitation, password: initialPassword }});
  assert.equal(login.status, 200);
  const analystCookie = login.headers.get('set-cookie')!.split(';')[0]!;
  assert.equal((await apiFetch('admin/users', {cookie})).status, 200);
  assert.equal((await apiFetch('admin/users/join.hospital/revoke', {cookie,body:{}})).status, 200);
  assert.equal((await apiFetch('account/me', {cookie: analystCookie})).status, 401);
});

test('anonymous retries recover the original intake and reject key reuse for a changed event', async () => {
  const key = crypto.randomUUID();
  const body = {
    type: 'domain', value: 'retry[.]example', category: 'phishing',
    detectedAt: new Date().toISOString(), proof: 'mock:' + crypto.randomUUID(),
  };
  const headers = { 'Idempotency-Key': key };
  const first = await apiFetch('threats/submit', { body, headers });
  assert.equal(first.status, 202);
  const retry = await apiFetch('threats/submit', { body, headers });
  assert.equal(retry.status, 202);
  assert.deepEqual(await retry.json(), await first.json());
  const conflict = await apiFetch('threats/submit', { body: { ...body, value: 'changed[.]example' }, headers });
  assert.equal(conflict.status, 409);
});
