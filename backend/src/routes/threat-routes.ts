import { createHash } from 'node:crypto';
import { Router } from 'express';
import type { AiEngineAdapter } from '../adapters/ai-engine.js';
import type { CardanoSettlementAdapter } from '../adapters/cardano.js';
import type { MidnightVerifier } from '../adapters/midnight.js';
import type { BackendConfig } from '../config/env.js';
import type { AccountRepository, IntelligenceRepository, StoredCampaign } from '../db/repositories.js';
import { canonicalizeIoc, computeIocHash } from '../schemas/canonicalizer.js';
import { demoProofSchema, threatSubmitSchema } from '../schemas/http-schemas.js';
import { OrchestratorHttpError, type ThreatOrchestrator } from '../services/orchestrator.js';
import {
  projectCampaign,
  projectIndicator,
  projectReceipt,
  projectSubmission,
  projectWarning,
  projectWorkspaceSummary,
  toWarningDisplaySector,
} from '../services/projections.js';
import type { AccountRecord, ActivityDto, StoredWarning, WarningDto } from '../types/domain.js';
import { requireActiveSession, requireAdmin, type RequestContext } from './middleware.js';

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function visibleWarningsForUser(
  repo: IntelligenceRepository,
  user: Readonly<AccountRecord>
): StoredWarning[] {
  const all = repo.listWarnings();
  if (user.role === 'admin') {
    return all;
  }
  return all.filter((warning) => {
    const displaySector = toWarningDisplaySector(warning.targetSector);
    return displaySector === user.sector || displaySector === 'All sectors';
  });
}

function visibleCampaignsForUser(
  repo: IntelligenceRepository,
  user: Readonly<AccountRecord>
): StoredCampaign[] {
  const all = repo.listCampaigns();
  if (user.role === 'admin') {
    return all;
  }
  const visibleCampaignIds = new Set(
    visibleWarningsForUser(repo, user).map((warning) => warning.campaignId)
  );
  return all.filter((campaign) => visibleCampaignIds.has(campaign.campaignId));
}

function buildCampaignIndicators(
  repo: IntelligenceRepository,
  campaign: Readonly<StoredCampaign>
) {
  return campaign.iocHashes.flatMap((hash) => {
    const ioc = repo.findIoc(hash);
    return ioc ? [projectIndicator(ioc, campaign.campaignId)] : [];
  });
}

export function createThreatRouter(deps: {
  readonly config: BackendConfig;
  readonly accounts: AccountRepository;
  readonly repo: IntelligenceRepository;
  readonly orchestrator: ThreatOrchestrator;
  readonly midnight: MidnightVerifier;
  readonly aiEngine: AiEngineAdapter;
  readonly cardano: CardanoSettlementAdapter;
}): Router {
  const router = Router();
  const { config, accounts, repo, orchestrator, midnight, aiEngine, cardano } = deps;

  router.get('/health', async (_req, res) => {
    const [midnightHealth, aiHealth, cardanoHealth] = await Promise.all([
      midnight.checkHealth(),
      aiEngine.checkHealth(),
      cardano.checkHealth(),
    ]);
    const isLive =
      config.midnightMode === 'live' ||
      config.cardanoMode === 'live' ||
      config.aiEngineMode === 'live';

    res.status(200).json({
      status: 'available',
      mode: isLive ? 'live' : 'mock',
      dependencies: {
        database: 'ok',
        midnight: midnightHealth,
        aiEngine: aiHealth,
        cardano: cardanoHealth,
      },
    });
  });

  if (config.enableDemoProver) {
    router.post('/demo/proof', async (req, res) => {
      const parsed = demoProofSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid demo proof request.' });
        return;
      }
      try {
        const canonical = canonicalizeIoc(parsed.data.value, parsed.data.type);
        const iocHash = computeIocHash(canonical);
        const proof = await midnight.generateDemoProof({
          org: parsed.data.org,
          canonicalIocHash: iocHash,
          category: parsed.data.category,
        });
        res.status(200).json({ ...proof, canonicalIocHash: iocHash });
      } catch (error: unknown) {
        res.status(400).json({
          error: error instanceof Error ? error.message : 'Unable to generate proof.',
        });
      }
    });
  }

  router.post('/threats/submit', async (req: RequestContext, res) => {
    const parsed = threatSubmitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide the required indicator fields and a valid proof.' });
      return;
    }
    const attemptKey = req.get('Idempotency-Key');
    if (attemptKey !== undefined && !/^[A-Za-z0-9_-]{32,96}$/.test(attemptKey)) {
      return res.status(400).json({ error: 'Invalid submission attempt key.' });
    }
    try {
      const accepted = await orchestrator.submitThreat(parsed.data, attemptKey);
      res.status(202).json(accepted);
    } catch (error: unknown) {
      if (error instanceof OrchestratorHttpError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      throw error;
    }
  });

  router.get('/submissions/:id', (req: RequestContext, res) => {
    const user = req.user;
    const tracking = req.trackingToken;
    if (user?.firstLogin) {
      res.status(403).json({ error: 'Change your initial password to continue.' });
      return;
    }
    if (!user && !tracking) {
      res.status(401).json({ error: 'Sign in or provide the submission tracking credential.' });
      return;
    }

    const record = repo.findSubmissionById(String(req.params.id));
    const authorized =
      Boolean(record) &&
      (user?.role === 'admin' ||
        (Boolean(tracking) && sha256Hex(tracking!) === record!.trackingTokenHash));

    if (!record || !authorized) {
      res.status(404).json({ error: 'Submission unavailable.' });
      return;
    }

    res.status(200).json(projectSubmission(record));
  });

  router.get('/campaigns/:id', (req: RequestContext, res) => {
    const user = req.user;
    const tracking = req.trackingToken;
    if (user?.firstLogin) {
      res.status(403).json({ error: 'Change your initial password to continue.' });
      return;
    }
    if (!user && !tracking) {
      res.status(401).json({ error: 'Sign in or provide the submission tracking credential.' });
      return;
    }

    const campaignId = String(req.params.id);
    const campaign = repo.findCampaignById(campaignId);
    if (!campaign) {
      res.status(404).json({ error: 'Campaign unavailable.' });
      return;
    }

    if (tracking) {
      const trackedSub = repo.findTrackedSubmissionByCampaign(campaignId, sha256Hex(tracking));
      if (trackedSub && trackedSub.status === 'PUBLISHED') {
        const receipt = trackedSub.receiptId ? repo.findReceiptById(trackedSub.receiptId) : undefined;
        res.status(200).json(
          projectCampaign(campaign, buildCampaignIndicators(repo, campaign), {
            zkVerified: trackedSub.verified,
            transactions: receipt
              ? [{ txHash: receipt.txHash, ...(receipt.isDemo ? { demo: true } : {}) }]
              : undefined,
          })
        );
        return;
      }
    }

    if (!user) {
      res.status(404).json({ error: 'Campaign unavailable.' });
      return;
    }

    const visibleCampaigns = visibleCampaignsForUser(repo, user);
    const allowed = visibleCampaigns.some((item) => item.campaignId === campaignId);
    if (!allowed) {
      res.status(404).json({ error: 'Campaign unavailable.' });
      return;
    }

    const relatedWarnings = visibleWarningsForUser(repo, user).filter(
      (warning) => warning.campaignId === campaignId
    );
    const outcomes = relatedWarnings.flatMap((warning) =>
      warning.zkVerified === undefined ? [] : [warning.zkVerified]
    );
    const publishedSubs = repo.listPublishedSubmissionsForCampaign(campaignId);
    const txMap = new Map<string, { readonly txHash: string; readonly demo?: boolean }>();

    for (const warning of relatedWarnings) {
      if (warning.receiptId) {
        const receipt = repo.findReceiptById(warning.receiptId);
        if (receipt) {
          txMap.set(receipt.txHash, {
            txHash: receipt.txHash,
            ...(receipt.isDemo ? { demo: true } : {}),
          });
        }
      }
    }
    if (user.role === 'admin') {
      for (const sub of publishedSubs) {
        if (sub.receiptId) {
          const receipt = repo.findReceiptById(sub.receiptId);
          if (receipt) {
            txMap.set(receipt.txHash, {
              txHash: receipt.txHash,
              ...(receipt.isDemo ? { demo: true } : {}),
            });
          }
        }
      }
    }

    const zkVerified =
      outcomes.length > 0
        ? outcomes.every(Boolean)
        : publishedSubs.length > 0
          ? publishedSubs.every((s) => s.verified)
          : undefined;

    res.status(200).json(
      projectCampaign(campaign, buildCampaignIndicators(repo, campaign), {
        zkVerified,
        transactions: txMap.size > 0 ? [...txMap.values()] : undefined,
      })
    );
  });

  router.get('/receipts/:id', (req: RequestContext, res) => {
    const user = req.user;
    const tracking = req.trackingToken;
    if (user?.firstLogin) {
      res.status(403).json({ error: 'Change your initial password to continue.' });
      return;
    }
    if (!user && !tracking) {
      res.status(401).json({ error: 'Sign in or provide the submission tracking credential.' });
      return;
    }

    const receiptId = String(req.params.id);
    const receipt = repo.findReceiptById(receiptId);
    if (!receipt) {
      res.status(404).json({ error: 'Receipt unavailable.' });
      return;
    }

    if (tracking) {
      const sub = repo.findSubmissionById(receipt.submissionId);
      if (
        sub &&
        sha256Hex(tracking) === sub.trackingTokenHash &&
        (sub.status === 'ANCHORED' || sub.status === 'PUBLISHED')
      ) {
        res.status(200).json(projectReceipt(receipt));
        return;
      }
    }

    if (!user) {
      res.status(404).json({ error: 'Receipt unavailable.' });
      return;
    }

    if (
      user.role !== 'admin' &&
      !visibleWarningsForUser(repo, user).some((warning) => warning.receiptId === receiptId)
    ) {
      res.status(404).json({ error: 'Receipt unavailable.' });
      return;
    }

    res.status(200).json(projectReceipt(receipt));
  });

  router.get('/warnings', requireActiveSession, (req: RequestContext, res) => {
    const warnings = visibleWarningsForUser(repo, req.user!).map(projectWarning);
    res.status(200).json(warnings);
  });

  router.get('/warnings/:id', requireActiveSession, (req: RequestContext, res) => {
    const warningId = String(req.params.id);
    const match = visibleWarningsForUser(repo, req.user!).find(
      (warning) => warning.warningId === warningId
    );
    if (!match) {
      res.status(404).json({ error: 'Warning unavailable.' });
      return;
    }
    res.status(200).json(projectWarning(match));
  });

  router.get('/workspace', requireActiveSession, (req: RequestContext, res) => {
    const user = req.user!;
    const warnings: WarningDto[] = visibleWarningsForUser(repo, user).map(projectWarning);
    const campaigns = visibleCampaignsForUser(repo, user).map((campaign) =>
      projectCampaign(campaign, buildCampaignIndicators(repo, campaign))
    );
    res.status(200).json(projectWorkspaceSummary(warnings, campaigns));
  });

  router.get('/admin/submissions', requireAdmin, (_req: RequestContext, res) => {
    res.status(200).json(repo.listSubmissions().map(projectSubmission));
  });

  router.get('/threats/feed', requireAdmin, (_req: RequestContext, res) => {
    const campaigns = repo.listCampaigns();
    const campaignByIocHash = new Map<string, string>();
    for (const campaign of campaigns) {
      for (const iocHash of campaign.iocHashes) {
        campaignByIocHash.set(iocHash, campaign.campaignId);
      }
    }
    const publishedIocHashes = new Set(
      repo
        .listSubmissions()
        .filter((s) => s.status === 'PUBLISHED')
        .map((s) => s.iocHash)
    );
    const indicators = repo
      .listIocs()
      .filter((ioc) => publishedIocHashes.has(ioc.iocHash))
      .map((ioc) => projectIndicator(ioc, campaignByIocHash.get(ioc.iocHash)));
    res.status(200).json(indicators);
  });

  router.get('/admin/activity', requireAdmin, (req: RequestContext, res) => {
    const accountEvents = accounts.listAccountActivity();
    const warningEvents: ActivityDto[] = visibleWarningsForUser(repo, req.user!).map((w) => ({
      id: w.warningId,
      at: w.issuedAt,
      kind: 'Warning',
      description: w.title,
      reference: w.warningId,
    }));
    const submissionEvents: ActivityDto[] = repo.listSubmissions().map((s) => ({
      id: s.submissionId,
      at: s.timeWindow,
      kind: 'Submission',
      description: s.status,
      reference: s.submissionId,
    }));

    const combined = [...accountEvents, ...warningEvents, ...submissionEvents].sort((a, b) =>
      b.at.localeCompare(a.at)
    );
    res.status(200).json(combined);
  });

  return router;
}
