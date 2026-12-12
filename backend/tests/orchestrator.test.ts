import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { test } from 'node:test';
import { CardanoError } from '@cybershield/cardano-settlement';
import { LiveAiEngineAdapter } from '../src/adapters/ai-engine.js';
import type { CardanoSettlementAdapter } from '../src/adapters/cardano.js';
import { createBackendApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { createStageSchemaValidator } from '../src/schemas/schema-validator.js';

test('Orchestrator recovers from retryable CardanoError using same submissionId and original timestamp', async () => {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'sqlite::memory:',
    MIDNIGHT_MODE: 'mock',
    CARDANO_MODE: 'mock',
    AI_ENGINE_MODE: 'mock',
    RETRY_BASE_MS: '100',
    MAX_CARDANO_RETRIES: '3',
  });

  let attempts = 0;
  const seenInputs: { submissionId: string; timestamp: string }[] = [];
  const flakyCardano: CardanoSettlementAdapter = {
    isDemo: true,
    async anchor(input) {
      attempts += 1;
      seenInputs.push({ submissionId: input.submissionId, timestamp: input.timestamp });
      if (attempts === 1) {
        throw new CardanoError('CONFIRMATION_TIMEOUT', 'Pending on Preprod', { retryable: true });
      }
      const txHash = 'a'.repeat(64);
      const commitment = 'b'.repeat(64);
      return {
        isDemo: true,
        receipt: {
          receiptId: `${txHash}:${commitment}`,
          submissionId: input.submissionId,
          iocCommitment: commitment,
          category: input.category,
          timeWindow: '2026-12-11T08:00:00.000Z',
          zkNullifier: input.zkNullifier,
          txHash,
          anchoredAt: '2026-12-11T08:05:00.000Z',
        },
      };
    },
    async verifyReceipt() {
      return true;
    },
    async checkHealth() {
      return { status: 'ok', mode: 'mock' };
    },
  };

  const runtime = await createBackendApp(config, { cardano: flakyCardano });
  try {
    const originalTimestamp = '2026-12-11T08:37:00.000Z';
    const accepted = await runtime.orchestrator.submitThreat({
      type: 'domain',
      value: 'retry-test[.]example',
      category: 'phishing',
      detectedAt: originalTimestamp,
      sector: 'Banking',
      proof: `mock:${crypto.randomUUID()}`,
    });

    await runtime.orchestrator.drain();

    // First attempt failed retryably -> stage stays CORRELATED with retrying = true
    const mid = runtime.intelligence.findSubmissionById(accepted.id)!;
    assert.equal(mid.status, 'CORRELATED');
    assert.equal(mid.retrying, true);
    assert.equal(mid.retryCount, 1);

    // Wait for backoff retry (~100ms) + drain
    await new Promise((resolve) => setTimeout(resolve, 250));
    await runtime.orchestrator.drain();

    const final = runtime.intelligence.findSubmissionById(accepted.id)!;
    assert.equal(final.status, 'PUBLISHED');
    assert.equal(final.retrying, false);
    assert.equal(attempts, 2);
    assert.equal(seenInputs[0]!.submissionId, seenInputs[1]!.submissionId);
    assert.equal(seenInputs[0]!.timestamp, originalTimestamp);
    assert.equal(seenInputs[1]!.timestamp, originalTimestamp);
  } finally {
    runtime.close();
  }
});

test('Orchestrator marks submission REJECTED on invalid Midnight proof without calling AI or Cardano', async () => {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'sqlite::memory:',
    MIDNIGHT_MODE: 'mock',
    CARDANO_MODE: 'mock',
    AI_ENGINE_MODE: 'mock',
  });

  let cardanoCalled = false;
  const spyCardano: CardanoSettlementAdapter = {
    isDemo: true,
    async anchor() {
      cardanoCalled = true;
      throw new Error('Should not be called');
    },
    async verifyReceipt() {
      return false;
    },
    async checkHealth() {
      return { status: 'ok', mode: 'mock' };
    },
  };

  const runtime = await createBackendApp(config, { cardano: spyCardano });
  try {
    const accepted = await runtime.orchestrator.submitThreat({
      type: 'domain',
      value: 'forged-proof[.]example',
      category: 'phishing',
      detectedAt: '2026-12-11T09:00:00.000Z',
      proof: 'forged-invalid-proof',
    });

    await runtime.orchestrator.drain();

    const record = runtime.intelligence.findSubmissionById(accepted.id)!;
    assert.equal(record.status, 'REJECTED');
    assert.equal(record.verified, false);
    assert.match(record.failureReason ?? '', /Invalid/i);
    assert.equal(cardanoCalled, false);
  } finally {
    runtime.close();
  }
});

test('LiveAiEngineAdapter replays historical IOCs chronologically when AI Engine restarts with campaignCount === 0', async () => {
  const replayedOrder: string[] = [];
  let campaignCount = 0;

  const mockAiServer: Server = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', campaignCount, warningCount: 0 }));
      return;
    }
    if (req.method === 'POST' && req.url === '/correlate') {
      let body = '';
      req.on('data', (chunk) => {
        body += String(chunk);
      });
      req.on('end', () => {
        const parsed = JSON.parse(body) as { rawValue: string; timestamp: string };
        replayedOrder.push(parsed.rawValue);
        campaignCount = 1;
        const hash = 'a'.repeat(64);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ioc: {
              iocHash: hash,
              iocType: 'domain',
              canonicalValue: 'one[.]example',
              category: 'phishing',
              confidenceState: 'unverified',
              corroborationCount: 1,
              timestamp: parsed.timestamp,
            },
            campaign: {
              campaignId: 'cmp-replayed-1',
              name: 'Phishing-CMP-Replayed',
              primaryCategory: 'phishing',
              confidenceScore: 0.7,
              confidenceState: 'unverified',
              status: 'active',
              firstSeen: parsed.timestamp,
              lastSeen: parsed.timestamp,
              iocHashes: [hash],
              evidence: [{ relation: 'shared_ip', summary: 'Replayed link', weight: 0.7 }],
            },
            warning: null,
            confidenceState: 'unverified',
          })
        );
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => mockAiServer.listen(0, '127.0.0.1', () => resolve()));
  const port = (mockAiServer.address() as { port: number }).port;

  try {
    const validator = createStageSchemaValidator();
    const adapter = new LiveAiEngineAdapter(`http://127.0.0.1:${port}`, 3000, validator);

    await adapter.ensureGraphHydrated(() => [
      {
        rawValue: 'first.example',
        iocType: 'domain',
        category: 'phishing',
        timestamp: '2026-12-11T01:00:00.000Z',
        targetSector: 'banking',
        mitreTechniques: [],
      },
      {
        rawValue: 'second.example',
        iocType: 'domain',
        category: 'phishing',
        timestamp: '2026-12-11T02:00:00.000Z',
        targetSector: 'telecom',
        mitreTechniques: [],
      },
    ]);

    assert.deepEqual(replayedOrder, ['first.example', 'second.example']);
    const health = await adapter.checkHealth();
    assert.equal(health.status, 'ok');
    assert.equal(health.campaignCount, 1);
  } finally {
    await new Promise<void>((resolve) => mockAiServer.close(() => resolve()));
  }
});
