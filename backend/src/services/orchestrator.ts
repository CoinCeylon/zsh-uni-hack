import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { AiEngineAdapter, AiCorrelationResponse } from '../adapters/ai-engine.js';
import { AiEngineError } from '../adapters/ai-engine.js';
import { CardanoError, type CardanoSettlementAdapter } from '../adapters/cardano.js';
import type { MidnightVerifier } from '../adapters/midnight.js';
import type { BackendConfig } from '../config/env.js';
import { logAnonymousIntake, logger } from '../config/logger.js';
import type { IntelligenceRepository, StoredCampaign } from '../db/repositories.js';
import {
  canonicalizeIoc,
  computeIocHash,
  defangIoc,
  toHourlyTimeWindow,
} from '../schemas/canonicalizer.js';
import type { StageSchemaValidator } from '../schemas/schema-validator.js';
import type {
  AiReplayPayload,
  DisplaySector,
  IndicatorType,
  StoredSubmission,
  StoredWarning,
  ThreatCategory,
  WarningDto,
} from '../types/domain.js';
import {
  projectWarning,
  resolveCampaignDisplaySector,
  toInternalSector,
  toDisplaySector,
} from './projections.js';

export class OrchestratorHttpError extends Error {
  constructor(
    message: string,
    readonly statusCode: number
  ) {
    super(message);
    this.name = 'OrchestratorHttpError';
  }
}

export interface ThreatSubmitInput {
  readonly type: IndicatorType;
  readonly value: string;
  readonly category: ThreatCategory;
  readonly detectedAt: string;
  readonly sector?: DisplaySector;
  readonly techniques?: string[];
  readonly proof: string;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export class ThreatOrchestrator {
  private readonly inFlight = new Set<Promise<void>>();
  private readonly retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private closed = false;

  constructor(
    private readonly config: BackendConfig,
    private readonly repo: IntelligenceRepository,
    private readonly validator: StageSchemaValidator,
    private readonly midnight: MidnightVerifier,
    private readonly aiEngine: AiEngineAdapter,
    private readonly cardano: CardanoSettlementAdapter,
    private readonly onWarningPublished?: (warning: WarningDto) => void
  ) {}

  async submitThreat(input: ThreatSubmitInput, attemptKey?: string): Promise<{
    readonly id: string;
    readonly stage: 'RECEIVED';
    readonly trackingToken: string;
  }> {
    const trackingToken = attemptKey ?? randomBytes(24).toString('base64url');
    const trackingTokenHash = sha256Hex(trackingToken);
    const requestHash = attemptKey ? sha256Hex(JSON.stringify(input)) : undefined;
    const previous = requestHash ? this.repo.findSubmissionAttempt(trackingTokenHash) : undefined;
    if (previous) {
      if (previous.request_hash !== requestHash) {
        throw new OrchestratorHttpError('This submission attempt key was used for different indicator details.', 409);
      }
      return { id: previous.submission_id, stage: 'RECEIVED', trackingToken };
    }

    let canonical: string;
    try {
      canonical = canonicalizeIoc(input.value, input.type);
    } catch (error: unknown) {
      throw new OrchestratorHttpError(
        error instanceof Error ? error.message : 'Invalid indicator value.',
        400
      );
    }

    const iocHash = computeIocHash(canonical);
    if (this.midnight.isDuplicateProofOrNullifier(input.proof, iocHash)) {
      throw new OrchestratorHttpError('This proof or nullifier was already submitted.', 409);
    }

    const submissionId = `sub-${randomUUID()}`;
    const now = new Date().toISOString();
    const timeWindow = toHourlyTimeWindow(input.detectedAt);
    const internalSector = input.sector ? toInternalSector(input.sector) : undefined;
    const defanged = defangIoc(canonical, input.type);

    const initialIoc = this.validator.assertIoc({
      iocHash,
      iocType: input.type,
      canonicalValue: defanged,
      category: input.category,
      ...(internalSector ? { targetSector: internalSector } : {}),
      ...(input.techniques && input.techniques.length > 0 ? { mitreTechniques: input.techniques } : {}),
      confidenceState: 'unverified',
      corroborationCount: 1,
      timestamp: input.detectedAt,
    });

    const replayPayload: AiReplayPayload = {
      rawValue: input.value,
      iocType: input.type,
      category: input.category,
      timestamp: input.detectedAt,
      targetSector: internalSector ?? null,
      mitreTechniques: input.techniques ?? [],
    };

    const submission: StoredSubmission = {
      submissionId,
      trackingTokenHash,
      iocHash,
      zkProof: input.proof,
      zkNullifier: '0'.repeat(64),
      merkleRoot: '0'.repeat(64),
      verified: false,
      status: 'RECEIVED',
      retrying: false,
      retryCount: 0,
      timeWindow,
      originalTimestamp: input.detectedAt,
      submittedAt: now,
      updatedAt: now,
    };

    this.repo.transaction(() => {
      if (!this.repo.findIoc(iocHash)) this.repo.upsertIoc(initialIoc, replayPayload);
      this.repo.createSubmission(submission);
      if (requestHash) this.repo.rememberSubmissionAttempt(trackingTokenHash, requestHash, submissionId);
    });
    logAnonymousIntake({ submissionId, stage: 'RECEIVED', timeWindow });

    this.scheduleProcessing(submissionId, replayPayload);

    return {
      id: submissionId,
      stage: 'RECEIVED',
      trackingToken,
    };
  }

  async recoverPendingSubmissions(): Promise<void> {
    await this.hydrateAiEngineSafely();
    const incomplete = this.repo.listIncompleteSubmissions();
    for (const item of incomplete) {
      const ioc = this.repo.findIoc(item.iocHash);
      if (!ioc) continue;
      const replayPayload: AiReplayPayload = {
        rawValue: ioc.canonicalValue,
        iocType: ioc.iocType,
        category: ioc.category,
        timestamp: item.originalTimestamp,
        targetSector: ioc.targetSector ?? null,
        mitreTechniques: ioc.mitreTechniques ?? [],
      };
      this.scheduleProcessing(item.submissionId, replayPayload);
    }
  }

  private async hydrateAiEngineSafely(): Promise<void> {
    try {
      await this.aiEngine.ensureGraphHydrated(
        () => this.repo.listIocReplayPayloads(),
        (res) => this.persistCorrelation(res)
      );
    } catch (error: unknown) {
      logger.warn(
        { error: error instanceof Error ? error.message : String(error) },
        'AI Engine startup hydration skipped; will retry on correlation'
      );
    }
  }

  private scheduleProcessing(submissionId: string, replayPayload: AiReplayPayload): void {
    if (this.closed) return;
    const task = new Promise<void>((resolve) => {
      setImmediate(() => {
        void this.processSubmission(submissionId, replayPayload).finally(resolve);
      });
    });
    this.inFlight.add(task);
    void task.finally(() => this.inFlight.delete(task));
  }

  async drain(): Promise<void> {
    while (this.inFlight.size > 0) {
      await Promise.allSettled([...this.inFlight]);
    }
  }

  shutdown(): void {
    this.closed = true;
    for (const timer of this.retryTimers.values()) {
      clearTimeout(timer);
    }
    this.retryTimers.clear();
  }

  async processSubmission(submissionId: string, replayPayload: AiReplayPayload): Promise<void> {
    let sub = this.repo.findSubmissionById(submissionId);
    if (!sub || sub.status === 'PUBLISHED' || sub.status === 'REJECTED') {
      return;
    }

    try {
      if (sub.status === 'RECEIVED') {
        const ioc = this.repo.findIoc(sub.iocHash);
        if (!ioc) {
          this.rejectSubmission(sub, 'Indicator record unavailable for validation.');
          return;
        }
        this.validator.assertIoc(ioc);
        sub = this.repo.updateSubmission(submissionId, { status: 'VALIDATED' });
        logAnonymousIntake({ submissionId, stage: 'VALIDATED', timeWindow: sub.timeWindow });
      }

      if (sub.status === 'VALIDATED') {
        const verification = await this.midnight.verifySubmissionProof({
          proof: sub.zkProof,
          canonicalIocHash: sub.iocHash,
          category: replayPayload.category,
          report: {
            indicatorType: replayPayload.iocType,
            category: replayPayload.category,
            timestamp: replayPayload.timestamp,
            sector: replayPayload.targetSector ? toDisplaySector(replayPayload.targetSector) : '',
            techniques: replayPayload.mitreTechniques,
          },
        });

        const submissionRecord = this.validator.assertSubmission({
          submissionId: sub.submissionId,
          iocHash: sub.iocHash,
          zkProof: verification.zkProof,
          zkNullifier: verification.zkNullifier,
          merkleRoot: verification.merkleRoot,
          verified: verification.verified,
          status: verification.verified ? 'PRIVACY_VERIFIED' : 'REJECTED',
          ...(verification.reason ? { failureReason: verification.reason } : {}),
          submittedAt: sub.submittedAt,
        });

        if (!submissionRecord.verified) {
          this.rejectSubmission(
            sub,
            verification.reason ?? 'Midnight membership verification failed.',
            verification.zkNullifier,
            verification.merkleRoot
          );
          return;
        }

        // Only increment global corroboration once the proof passes Midnight verification
        const hasPriorVerifiedForIoc = this.repo.listSubmissions().some(
          (other) =>
            other.iocHash === sub!.iocHash &&
            other.verified &&
            other.submissionId !== sub!.submissionId
        );
        if (hasPriorVerifiedForIoc) {
          this.repo.incrementIocCorroboration(sub.iocHash);
        }

        sub = this.repo.updateSubmission(submissionId, {
          verified: true,
          zkNullifier: verification.zkNullifier,
          merkleRoot: verification.merkleRoot,
          status: 'PRIVACY_VERIFIED',
          failureReason: null,
        });
        logAnonymousIntake({ submissionId, stage: 'PRIVACY_VERIFIED', timeWindow: sub.timeWindow });
      }

      if (sub.status === 'PRIVACY_VERIFIED') {
        await this.aiEngine.ensureGraphHydrated(
          () => this.repo.listIocReplayPayloads(),
          (res) => this.persistCorrelation(res)
        );
        const aiResult = await this.aiEngine.correlate(replayPayload);
        this.persistCorrelation(aiResult, replayPayload);
        sub = this.repo.updateSubmission(submissionId, {
          status: 'CORRELATED',
          campaignId: aiResult.campaign.campaignId,
          retrying: false,
          failureReason: null,
        });
        logAnonymousIntake({ submissionId, stage: 'CORRELATED', timeWindow: sub.timeWindow });
      }

      if (sub.status === 'CORRELATED') {
        const anchorResult = await this.cardano.anchor({
          submissionId: sub.submissionId,
          iocHash: sub.iocHash,
          category: replayPayload.category,
          zkNullifier: sub.zkNullifier,
          timestamp: sub.originalTimestamp,
        });

        this.validator.assertReceipt(anchorResult.receipt);
        this.repo.upsertReceipt({
          ...anchorResult.receipt,
          isDemo: anchorResult.isDemo,
        });

        sub = this.repo.updateSubmission(submissionId, {
          status: 'ANCHORED',
          receiptId: anchorResult.receipt.receiptId,
          retrying: false,
          failureReason: null,
          nextRetryAt: null,
        });
        logAnonymousIntake({ submissionId, stage: 'ANCHORED', timeWindow: sub.timeWindow });
      }

      if (sub.status === 'ANCHORED') {
        const receipt = sub.receiptId ? this.repo.findReceiptById(sub.receiptId) : undefined;
        const campaignId = sub.campaignId;
        if (campaignId) {
          this.finalizePublishedWarning(campaignId, receipt?.txHash, receipt?.receiptId);
        }
        sub = this.repo.updateSubmission(submissionId, {
          status: 'PUBLISHED',
          retrying: false,
          failureReason: null,
          nextRetryAt: null,
        });
        logAnonymousIntake({ submissionId, stage: 'PUBLISHED', timeWindow: sub.timeWindow });
      }
    } catch (error: unknown) {
      if (error instanceof CardanoError && error.retryable) {
        this.scheduleRetry(sub, replayPayload, 'Cardano anchoring pending; retrying.');
        return;
      }
      if (error instanceof AiEngineError && error.retryable) {
        this.scheduleRetry(sub, replayPayload, 'Correlation service temporarily unavailable; retrying.');
        return;
      }
      const safeMessage =
        error instanceof AiEngineError || error instanceof CardanoError
          ? error.message
          : 'Submission processing failed.';
      this.rejectSubmission(sub, safeMessage);
    }
  }

  private persistCorrelation(res: AiCorrelationResponse, replayPayload?: AiReplayPayload): void {
    const existingIoc = this.repo.findIoc(res.ioc.iocHash);
    const fallbackReplay: AiReplayPayload = replayPayload ?? {
      rawValue: res.ioc.canonicalValue ?? res.ioc.iocHash,
      iocType: res.ioc.iocType,
      category: res.ioc.category,
      timestamp: res.ioc.timestamp,
      targetSector: res.ioc.targetSector ?? null,
      mitreTechniques: res.ioc.mitreTechniques ?? [],
    };
    this.repo.upsertIoc(
      {
        ...res.ioc,
        canonicalValue: res.ioc.canonicalValue ?? existingIoc?.canonicalValue ?? res.ioc.iocHash,
      },
      fallbackReplay
    );

    const displaySector = resolveCampaignDisplaySector(res.campaign.targetedSectors);
    const storedCampaign: StoredCampaign = {
      ...res.campaign,
      summary:
        res.campaign.evidence.map((e) => e.summary).join(' ') ||
        `Correlated ${res.campaign.primaryCategory} activity.`,
      displaySector,
      updatedAt: new Date().toISOString(),
    };
    this.repo.upsertCampaign(storedCampaign);

    if (res.warning) {
      const existingWarning = this.repo.findWarningById(res.warning.warningId);
      const mergedTxHashes = Array.from(
        new Set([...(existingWarning?.cardanoTxHashes ?? []), ...(res.warning.cardanoTxHashes ?? [])])
      );
      this.repo.upsertWarning({
        ...res.warning,
        cardanoTxHashes: mergedTxHashes,
        receiptId: existingWarning?.receiptId,
      });
    }
  }

  private finalizePublishedWarning(
    campaignId: string,
    txHash: string | undefined,
    receiptId: string | undefined
  ): void {
    const warning = this.repo.findWarningById(`warn-${campaignId}`);
    if (!warning) return;

    const publishedSubs = this.repo.listPublishedSubmissionsForCampaign(campaignId);
    const allVerified = publishedSubs.every((item) => item.verified);
    const zkVerified = warning.zkVerified ?? (publishedSubs.length > 0 ? allVerified : true);

    const cardanoTxHashes = txHash
      ? Array.from(new Set([...(warning.cardanoTxHashes ?? []), txHash]))
      : (warning.cardanoTxHashes ?? []);

    const finalized: StoredWarning = {
      ...warning,
      cardanoTxHashes,
      zkVerified,
      receiptId: receiptId ?? warning.receiptId,
    };

    // Validate against warning.schema.json (without internal receiptId)
    const { receiptId: _ignored, ...schemaPayload } = finalized;
    this.validator.assertWarning(schemaPayload);
    this.repo.upsertWarning(finalized);

    this.onWarningPublished?.(projectWarning(finalized));
  }

  private scheduleRetry(
    sub: Readonly<StoredSubmission>,
    replayPayload: AiReplayPayload,
    reason: string
  ): void {
    const nextRetryCount = sub.retryCount + 1;
    if (nextRetryCount > this.config.maxCardanoRetries) {
      this.rejectSubmission(sub, `${reason} Retry limit reached.`);
      return;
    }

    const delayMs = Math.min(60_000, this.config.retryBaseMs * 2 ** (nextRetryCount - 1));
    const nextRetryAt = new Date(Date.now() + delayMs).toISOString();

    this.repo.updateSubmission(sub.submissionId, {
      retrying: true,
      retryCount: nextRetryCount,
      nextRetryAt,
      failureReason: reason,
    });
    logAnonymousIntake({
      submissionId: sub.submissionId,
      stage: sub.status,
      timeWindow: sub.timeWindow,
      detail: `retry=${nextRetryCount}`,
    });

    if (this.closed) return;
    const timer = setTimeout(() => {
      this.retryTimers.delete(sub.submissionId);
      const task = this.processSubmission(sub.submissionId, replayPayload);
      this.inFlight.add(task);
      void task.finally(() => this.inFlight.delete(task));
    }, delayMs);
    this.retryTimers.set(sub.submissionId, timer);
  }

  private rejectSubmission(
    sub: Readonly<StoredSubmission>,
    reason: string,
    zkNullifier?: string,
    merkleRoot?: string
  ): void {
    this.repo.updateSubmission(sub.submissionId, {
      status: 'REJECTED',
      verified: false,
      retrying: false,
      failureReason: reason,
      nextRetryAt: null,
      ...(zkNullifier ? { zkNullifier } : {}),
      ...(merkleRoot ? { merkleRoot } : {}),
    });
    logAnonymousIntake({
      submissionId: sub.submissionId,
      stage: 'REJECTED',
      timeWindow: sub.timeWindow,
      detail: reason,
    });
  }
}
