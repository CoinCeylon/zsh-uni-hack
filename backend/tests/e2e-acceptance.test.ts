import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { after, before, test } from 'node:test';
import { WebSocket } from 'ws';
import { createBackendApp, type BackendRuntime } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';

let runtime: BackendRuntime;
let server: Server;
let baseUrl: string;
let wsBaseUrl: string;

async function apiFetch(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    token?: string;
  } = {}
) {
  return fetch(`${baseUrl}/api/${path}`, {
    method: options.method ?? (options.body ? 'POST' : 'GET'),
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.cookie ? { Cookie: options.cookie } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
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
    ADMIN_BOOTSTRAP_USERNAME: 'admin',
    ADMIN_BOOTSTRAP_PASSWORD: 'Admin-Test-Password-123!',
    ADMIN_BOOTSTRAP_EMAIL: 'admin@cybershield.test',
    RATE_LIMIT_MAX_AUTH: '500',
    RATE_LIMIT_MAX_SUBMIT: '500',
  });
  runtime = await createBackendApp(config);
  server = createServer(runtime.app);
  runtime.broadcaster.attach(server, runtime.authService);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
  wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
});

after(async () => {
  runtime.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test('3-Org E2E acceptance: Bank A + Telco B correlate, anchor, and notify Hospital C via REST & WS without identity leakage', async () => {
  const healthRes = await apiFetch('health');
  assert.equal(healthRes.status, 200);
  const health = (await healthRes.json()) as { status: string };
  assert.equal(health.status, 'available');

  // Provision a Healthcare analyst (Hospital C) and a Banking analyst
  const adminLogin = await apiFetch('auth/login', {
    body: { username: 'admin', password: 'Admin-Test-Password-123!' },
  });
  assert.equal(adminLogin.status, 200);
  const adminCookie = adminLogin.headers.get('set-cookie')!.split(';')[0]!;

  const regRes = await apiFetch('auth/register', {
    cookie: adminCookie,
    body: {
      username: 'hospital.c',
      displayName: 'Hospital C SOC',
      email: 'soc@hospital-c.test',
      role: 'analyst',
      sector: 'Healthcare',
    },
  });
  const invite = (await regRes.json()) as { invitation: string; initialPassword: string };
  const firstLogin = await apiFetch('auth/login', {
    body: {
      username: 'hospital.c',
      password: invite.initialPassword,
      invitation: invite.invitation,
    },
  });
  const firstCookie = firstLogin.headers.get('set-cookie')!.split(';')[0]!;
  const rotated = await apiFetch('auth/change-password', {
    cookie: firstCookie,
    body: { password: 'Hospital-C-Password-123!' },
  });
  const hospitalCookie = rotated.headers.get('set-cookie')!.split(';')[0]!;

  // Unauthenticated WS upgrade is rejected
  await assert.rejects(
    () =>
      new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(`${wsBaseUrl}/ws/alerts`);
        ws.on('open', () => resolve());
        ws.on('error', reject);
      })
  );

  // Connect Hospital C analyst to WS /ws/alerts
  const wsMessages: unknown[] = [];
  const ws = new WebSocket(`${wsBaseUrl}/ws/alerts`, {
    headers: { Cookie: hospitalCookie },
  });
  await new Promise<void>((resolve, reject) => {
    ws.on('open', () => resolve());
    ws.on('error', reject);
  });
  ws.on('message', (data) => {
    wsMessages.push(JSON.parse(data.toString('utf8')));
  });

  try {
    // 1. Bank A submits phishing domain anonymously targeting Healthcare
    const bankProofRes = await apiFetch('demo/proof', {
      body: {
        org: 'Bank A',
        type: 'domain',
        value: 'ceylon-portal-verify[.]example',
        category: 'phishing',
      },
    });
    assert.equal(bankProofRes.status, 200);
    const bankProof = (await bankProofRes.json()) as { proof: string };

    const bankSubmit = await apiFetch('threats/submit', {
      body: {
        type: 'domain',
        value: 'ceylon-portal-verify[.]example',
        category: 'phishing',
        detectedAt: '2026-12-11T10:15:00.000Z',
        sector: 'Healthcare',
        techniques: ['T1566'],
        proof: bankProof.proof,
      },
    });
    assert.equal(bankSubmit.status, 202);
    const bankTracking = (await bankSubmit.json()) as { id: string; trackingToken: string };
    await runtime.orchestrator.drain();

    // Negative test: Bank A resubmitting same canonical IOC in another form is rejected (409)
    const dupProofRes = await apiFetch('demo/proof', {
      body: {
        org: 'Bank A',
        type: 'domain',
        value: 'https://www.ceylon-portal-verify.example/',
        category: 'phishing',
      },
    });
    const dupProof = (await dupProofRes.json()) as { proof: string };
    const dupSubmit = await apiFetch('threats/submit', {
      body: {
        type: 'domain',
        value: 'https://www.ceylon-portal-verify.example/',
        category: 'phishing',
        detectedAt: '2026-12-11T10:20:00.000Z',
        proof: dupProof.proof,
      },
    });
    assert.equal(dupSubmit.status, 409);

    // 2. Telco B submits related domain anonymously
    const telcoProofRes = await apiFetch('demo/proof', {
      body: {
        org: 'Telco B',
        type: 'domain',
        value: 'ceylon-portal-login[.]example',
        category: 'phishing',
      },
    });
    const telcoProof = (await telcoProofRes.json()) as { proof: string };

    const telcoSubmit = await apiFetch('threats/submit', {
      body: {
        type: 'domain',
        value: 'ceylon-portal-login[.]example',
        category: 'phishing',
        detectedAt: '2026-12-11T10:25:00.000Z',
        sector: 'Healthcare',
        techniques: ['T1566'],
        proof: telcoProof.proof,
      },
    });
    assert.equal(telcoSubmit.status, 202);
    const telcoTracking = (await telcoSubmit.json()) as { id: string; trackingToken: string };
    await runtime.orchestrator.drain();

    // Submitter tracking status omits proof, nullifier, and salt
    const bankStatusRes = await apiFetch(`submissions/${bankTracking.id}`, {
      token: bankTracking.trackingToken,
    });
    assert.equal(bankStatusRes.status, 200);
    const bankStatus = (await bankStatusRes.json()) as Record<string, unknown>;
    assert.equal(bankStatus.stage, 'PUBLISHED');
    assert.equal(bankStatus.proofVerified, true);
    assert.equal('zkProof' in bankStatus, false);
    assert.equal('zkNullifier' in bankStatus, false);

    // 3. Hospital C receives warning via REST & WS /ws/alerts
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(wsMessages.length >= 1);
    const wsEvent = wsMessages[0] as { type: string; warning: { id: string; campaignId: string; receiptId?: string; proofVerified?: boolean } };
    assert.equal(wsEvent.type, 'warning');
    assert.equal(wsEvent.warning.proofVerified, true);
    assert.ok(wsEvent.warning.receiptId);

    const warningsRes = await apiFetch('warnings', { cookie: hospitalCookie });
    assert.equal(warningsRes.status, 200);
    const warnings = (await warningsRes.json()) as { id: string; campaignId: string; receiptId?: string }[];
    assert.equal(warnings.length, 1);

    const warningDetail = await apiFetch(`warnings/${warnings[0]!.id}`, { cookie: hospitalCookie });
    assert.equal(warningDetail.status, 200);

    // Hospital C inspects correlated campaign & graph evidence
    const campaignRes = await apiFetch(`campaigns/${warnings[0]!.campaignId}`, {
      cookie: hospitalCookie,
    });
    assert.equal(campaignRes.status, 200);
    const campaignPayload = (await campaignRes.json()) as {
      indicators: unknown[];
      evidence: { id: string }[];
      graph?: { edges: { evidenceId?: string }[] };
      transactions?: { txHash: string }[];
      zkVerified?: boolean;
    };
    assert.equal(campaignPayload.indicators.length, 2);
    assert.equal(campaignPayload.zkVerified, true);
    assert.ok(campaignPayload.transactions && campaignPayload.transactions.length >= 1);
    assert.ok(
      campaignPayload.graph?.edges.every((e) =>
        campaignPayload.evidence.some((ev) => ev.id === e.evidenceId)
      )
    );

    // Receipt hides salt, signedCbor, zkNullifier, and submissionId
    const receiptRes = await apiFetch(`receipts/${warnings[0]!.receiptId}`, {
      cookie: hospitalCookie,
    });
    assert.equal(receiptRes.status, 200);
    const receiptPayload = (await receiptRes.json()) as Record<string, unknown>;
    assert.match(String(receiptPayload.txHash), /^[a-f0-9]{64}$/);
    assert.equal('salt' in receiptPayload, false);
    assert.equal('zkNullifier' in receiptPayload, false);
    assert.equal('submissionId' in receiptPayload, false);

    // Workspace summary & Admin endpoints
    const workspaceRes = await apiFetch('workspace', { cookie: hospitalCookie });
    assert.equal(workspaceRes.status, 200);
    const workspace = (await workspaceRes.json()) as { volume: unknown[]; counts: { warnings: number } };
    assert.equal(workspace.volume.length, 7);
    assert.equal(workspace.counts.warnings, 1);

    const adminSubmissions = await (await apiFetch('admin/submissions', { cookie: adminCookie })).json() as unknown[];
    assert.equal(adminSubmissions.length, 2);

    const adminFeed = await (await apiFetch('threats/feed', { cookie: adminCookie })).json() as unknown[];
    assert.equal(adminFeed.length, 2);

    const adminActivity = await (await apiFetch('admin/activity', { cookie: adminCookie })).json() as {
      kind: string;
      description: string;
    }[];
    const serializedActivity = JSON.stringify(adminActivity);
    assert.equal(serializedActivity.includes('Bank A'), false);
    assert.equal(serializedActivity.includes('Telco B'), false);
    assert.equal(serializedActivity.includes(telcoTracking.trackingToken), false);

    // Scoped tracking-token access to campaign & receipt, plus 401/404 boundaries
    const trackedCampaign = await apiFetch(`campaigns/${warnings[0]!.campaignId}`, {
      token: telcoTracking.trackingToken,
    });
    assert.equal(trackedCampaign.status, 200);
    const trackedSub = await (
      await apiFetch(`submissions/${telcoTracking.id}`, { token: telcoTracking.trackingToken })
    ).json() as { receiptId?: string };
    assert.ok(trackedSub.receiptId);
    assert.equal(
      (await apiFetch(`receipts/${trackedSub.receiptId}`, { token: telcoTracking.trackingToken }))
        .status,
      200
    );

    // Banking analyst cannot read Healthcare-scoped warning, campaign, or receipt
    const bankDemo = await apiFetch('demo', { body: { role: 'analyst' } });
    assert.equal(bankDemo.status, 200);
    assert.equal((await apiFetch(`submissions/${bankTracking.id}`)).status, 401);
    assert.equal((await apiFetch(`campaigns/${warnings[0]!.campaignId}`)).status, 401);
    assert.equal((await apiFetch(`receipts/${warnings[0]!.receiptId}`)).status, 401);
    assert.equal(
      (await apiFetch(`warnings/nonexistent`, { cookie: hospitalCookie })).status,
      404
    );
    assert.equal(
      (await apiFetch(`campaigns/nonexistent`, { cookie: hospitalCookie })).status,
      404
    );
    assert.equal(
      (await apiFetch(`receipts/nonexistent`, { cookie: hospitalCookie })).status,
      404
    );
    assert.equal(
      (
        await apiFetch('threats/submit', {
          body: {
            type: 'ip',
            value: 'invalid-ip',
            category: 'c2',
            detectedAt: '2026-12-11T10:00:00.000Z',
            proof: `mock:${crypto.randomUUID()}`,
          },
        })
      ).status,
      400
    );
  } finally {
    ws.close();
  }
});
