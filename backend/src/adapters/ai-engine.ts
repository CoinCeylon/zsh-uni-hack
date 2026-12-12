import { createHash } from 'node:crypto';
import type { BackendConfig } from '../config/env.js';
import { logger } from '../config/logger.js';
import {
  canonicalizeIoc,
  computeIocHash,
  defangIoc,
} from '../schemas/canonicalizer.js';
import type { StageSchemaValidator } from '../schemas/schema-validator.js';
import type {
  AiReplayPayload,
  CampaignEvidenceItem,
  CampaignGraphEdge,
  CampaignGraphNode,
  CampaignRecord,
  ConfidenceState,
  IocRecord,
  WarningRecord,
} from '../types/domain.js';

export interface AiCorrelationResponse {
  readonly ioc: IocRecord;
  readonly campaign: CampaignRecord;
  readonly warning: WarningRecord | null;
  readonly confidenceState: ConfidenceState;
}

export interface AiEngineHealth {
  readonly status: 'ok' | 'unavailable';
  readonly mode: 'live' | 'mock';
  readonly campaignCount: number;
  readonly warningCount: number;
  readonly gnnWeightsLoaded?: boolean;
}

export interface AiEngineAdapter {
  correlate(payload: AiReplayPayload): Promise<AiCorrelationResponse>;
  ensureGraphHydrated(
    getHistory: () => AiReplayPayload[],
    onReplayResult?: (res: AiCorrelationResponse) => void
  ): Promise<void>;
  checkHealth(): Promise<AiEngineHealth>;
}

export class AiEngineError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly retryable: boolean
  ) {
    super(message);
    this.name = 'AiEngineError';
  }
}

export class LiveAiEngineAdapter implements AiEngineAdapter {
  private hydrationPromise: Promise<void> | undefined;

  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs: number,
    private readonly validator: StageSchemaValidator
  ) {}

  async checkHealth(): Promise<AiEngineHealth> {
    try {
      const response = await fetch(`${this.baseUrl}/health`, {
        method: 'GET',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) {
        return { status: 'unavailable', mode: 'live', campaignCount: 0, warningCount: 0 };
      }
      const data = (await response.json()) as {
        status?: string;
        campaignCount?: number;
        warningCount?: number;
        gnnWeightsLoaded?: boolean;
      };
      return {
        status: data.status === 'ok' ? 'ok' : 'unavailable',
        mode: 'live',
        campaignCount: data.campaignCount ?? 0,
        warningCount: data.warningCount ?? 0,
        gnnWeightsLoaded: data.gnnWeightsLoaded,
      };
    } catch {
      return { status: 'unavailable', mode: 'live', campaignCount: 0, warningCount: 0 };
    }
  }

  async ensureGraphHydrated(
    getHistory: () => AiReplayPayload[],
    onReplayResult?: (res: AiCorrelationResponse) => void
  ): Promise<void> {
    if (this.hydrationPromise) {
      return this.hydrationPromise;
    }
    this.hydrationPromise = (async () => {
      const health = await this.checkHealth();
      if (health.status !== 'ok' || health.campaignCount > 0) {
        return;
      }
      const payloads = getHistory();
      if (payloads.length === 0) {
        return;
      }
      logger.info({ count: payloads.length }, 'Replaying historical IOCs to rebuild AI Engine graph');
      for (const payload of payloads) {
        const result = await this.correlate(payload);
        onReplayResult?.(result);
      }
    })();

    try {
      await this.hydrationPromise;
    } finally {
      this.hydrationPromise = undefined;
    }
  }

  async correlate(payload: AiReplayPayload): Promise<AiCorrelationResponse> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/correlate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error: unknown) {
      throw new AiEngineError(
        error instanceof Error ? error.message : 'AI Engine unreachable',
        503,
        true
      );
    }

    if (response.status === 422) {
      const detail = (await response.json().catch(() => ({}))) as { detail?: string };
      throw new AiEngineError(detail.detail ?? 'Malformed indicator rejected by AI Engine', 400, false);
    }
    if (!response.ok) {
      throw new AiEngineError(`AI Engine HTTP ${response.status}`, response.status, response.status >= 500);
    }

    const raw = (await response.json()) as {
      ioc: unknown;
      campaign: unknown;
      warning: unknown;
      confidenceState: ConfidenceState;
    };

    const ioc = this.validator.assertIoc(raw.ioc);
    const campaign = this.validator.assertCampaign(raw.campaign);
    const warning = raw.warning === null || raw.warning === undefined ? null : this.validator.assertWarning(raw.warning);

    return {
      ioc,
      campaign,
      warning,
      confidenceState: raw.confidenceState,
    };
  }
}

const GENERIC_TOKENS = new Set(['com', 'net', 'org', 'io', 'lk', 'www', 'http', 'https', 'login', 'auth', 'verify']);

function domainTokens(canonical: string): Set<string> {
  const host = canonical.split('/')[0] ?? canonical;
  return new Set(
    host
      .split(/[-._]/)
      .filter((token) => token.length >= 3 && !GENERIC_TOKENS.has(token))
  );
}

function tokenSimilarity(a: string, b: string): number {
  const ta = domainTokens(a);
  const tb = domainTokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let overlap = 0;
  for (const t of ta) {
    if (tb.has(t)) overlap += 1;
  }
  const union = new Set([...ta, ...tb]).size;
  return union > 0 ? overlap / union : 0;
}

const MITIGATIONS_BY_CATEGORY: Record<string, string[]> = {
  phishing: [
    'Block correlated phishing domains at DNS/proxy gateways',
    'Enforce phishing-resistant MFA (FIDO2/WebAuthn) for targeted user portals',
  ],
  malware: [
    'Block malicious hashes and download URLs across EDR/AV policies',
    'Isolate endpoints exhibiting outbound connections to correlated infrastructure',
  ],
  c2: [
    'Sinkhole C2 domains and block destination IPs/ASNs at perimeter firewalls',
  ],
  ransomware: [
    'Isolate affected subnets and verify offline immutable backups',
  ],
};

export class MockAiEngineAdapter implements AiEngineAdapter {
  private readonly iocs = new Map<string, { ioc: IocRecord; canonical: string; ctx: AiReplayPayload; campaignId: string }>();
  private readonly campaigns = new Map<string, CampaignRecord>();
  private readonly warnings = new Map<string, WarningRecord>();
  private seq = 0;

  constructor(private readonly validator: StageSchemaValidator) {}

  async checkHealth(): Promise<AiEngineHealth> {
    return {
      status: 'ok',
      mode: 'mock',
      campaignCount: this.campaigns.size,
      warningCount: this.warnings.size,
      gnnWeightsLoaded: true,
    };
  }

  async ensureGraphHydrated(
    getHistory: () => AiReplayPayload[],
    onReplayResult?: (res: AiCorrelationResponse) => void
  ): Promise<void> {
    if (this.campaigns.size > 0) return;
    for (const payload of getHistory()) {
      const res = await this.correlate(payload);
      onReplayResult?.(res);
    }
  }

  async correlate(payload: AiReplayPayload): Promise<AiCorrelationResponse> {
    let canonical: string;
    try {
      canonical = canonicalizeIoc(payload.rawValue, payload.iocType);
    } catch (error: unknown) {
      throw new AiEngineError(
        error instanceof Error ? error.message : 'Invalid indicator',
        400,
        false
      );
    }

    const iocHash = computeIocHash(canonical);
    const existingEntry = this.iocs.get(iocHash);

    if (existingEntry) {
      const updatedIoc = this.validator.assertIoc({
        ...existingEntry.ioc,
        corroborationCount: existingEntry.ioc.corroborationCount + 1,
        confidenceState: 'corroborated',
        timestamp: payload.timestamp,
      });
      existingEntry.ioc = updatedIoc;
      const existingCampaign = this.campaigns.get(existingEntry.campaignId)!;
      const updatedCampaign = this.validator.assertCampaign({
        ...existingCampaign,
        confidenceState: 'corroborated',
        confidenceScore: Math.min(0.98, Math.max(existingCampaign.confidenceScore, 0.85)),
        lastSeen: payload.timestamp > existingCampaign.lastSeen ? payload.timestamp : existingCampaign.lastSeen,
      });
      this.campaigns.set(updatedCampaign.campaignId, updatedCampaign);
      const warning = this.buildOrUpdateWarning(updatedCampaign);
      return {
        ioc: updatedIoc,
        campaign: updatedCampaign,
        warning,
        confidenceState: updatedCampaign.confidenceState,
      };
    }

    // Match against existing IOCs by shared IP/ASN/cert, domain similarity, or same category+sector
    let matchedCampaignId: string | undefined;
    const newEvidence: CampaignEvidenceItem[] = [];

    for (const entry of this.iocs.values()) {
      if (payload.ip && entry.ctx.ip && payload.ip === entry.ctx.ip) {
        matchedCampaignId = entry.campaignId;
        newEvidence.push({
          relation: 'shared_ip',
          summary: `Indicators resolve to shared hosting IP ${payload.ip}`,
          weight: 0.85,
        });
      } else if (payload.asn && entry.ctx.asn && payload.asn === entry.ctx.asn) {
        matchedCampaignId = entry.campaignId;
        newEvidence.push({
          relation: 'shared_asn',
          summary: `Indicators share autonomous system ${payload.asn}`,
          weight: 0.72,
        });
      } else if (tokenSimilarity(canonical, entry.canonical) >= 0.34) {
        matchedCampaignId = entry.campaignId;
        newEvidence.push({
          relation: 'similar_domain',
          summary: 'Indicators share high-signal lexical tokens across lookalike domains',
          weight: 0.76,
        });
      } else if (
        entry.ioc.category === payload.category &&
        ((payload.targetSector && entry.ioc.targetSector === payload.targetSector) ||
          payload.mitreTechniques.some((t) => entry.ioc.mitreTechniques?.includes(t)))
      ) {
        matchedCampaignId = entry.campaignId;
        newEvidence.push({
          relation: 'co_occurring_ttp',
          summary: `Co-occurring ${payload.category} activity targeting ${payload.targetSector ?? 'consortium'}`,
          weight: 0.7,
        });
      }
      if (matchedCampaignId) break;
    }

    if (!matchedCampaignId) {
      this.seq += 1;
      const hashSuffix = createHash('sha256').update(iocHash).digest('hex').slice(0, 6);
      matchedCampaignId = `cmp-${String(this.seq).padStart(3, '0')}-${hashSuffix}`;
    }

    const previousCampaign = this.campaigns.get(matchedCampaignId);
    const iocHashes = previousCampaign ? Array.from(new Set([...previousCampaign.iocHashes, iocHash])) : [iocHash];
    const corroborated = iocHashes.length > 1;
    const confidenceState: ConfidenceState = corroborated ? 'corroborated' : 'unverified';
    const confidenceScore = corroborated ? 0.86 : 0.35;

    const ioc = this.validator.assertIoc({
      iocHash,
      iocType: payload.iocType,
      canonicalValue: defangIoc(canonical, payload.iocType),
      category: payload.category,
      ...(payload.targetSector ? { targetSector: payload.targetSector } : {}),
      ...(payload.mitreTechniques.length > 0 ? { mitreTechniques: payload.mitreTechniques } : {}),
      confidenceState,
      corroborationCount: 1,
      timestamp: payload.timestamp,
    });

    this.iocs.set(iocHash, { ioc, canonical, ctx: payload, campaignId: matchedCampaignId });

    const baseEvidence: CampaignEvidenceItem[] =
      newEvidence.length > 0
        ? newEvidence
        : [
            {
              relation: 'co_occurring_ttp',
              summary: `Initial ${payload.category} indicator observation awaiting corroboration`,
              weight: 0.35,
            },
          ];

    const mergedEvidence = previousCampaign
      ? [...previousCampaign.evidence, ...newEvidence].slice(0, 12)
      : baseEvidence;

    const sectors = Array.from(
      new Set([
        ...(previousCampaign?.targetedSectors ?? []),
        ...(payload.targetSector ? [payload.targetSector] : []),
      ])
    );
    const techniques = Array.from(
      new Set([...(previousCampaign?.mitreTechniques ?? []), ...payload.mitreTechniques])
    );

    const nodes: CampaignGraphNode[] = iocHashes.map((h) => {
      const rec = this.iocs.get(h)!;
      return {
        id: h,
        type: 'ioc',
        label: rec.ioc.canonicalValue ?? h.slice(0, 12),
        confidenceScore,
      };
    });
    const edges: CampaignGraphEdge[] = iocHashes.slice(1).map((h) => ({
      source: iocHashes[0]!,
      target: h,
      relation: newEvidence[0]?.relation === 'shared_ip' || newEvidence[0]?.relation === 'shared_asn' || newEvidence[0]?.relation === 'similar_domain'
        ? newEvidence[0].relation
        : 'belongs_to',
      weight: confidenceScore,
    }));

    const campaign = this.validator.assertCampaign({
      campaignId: matchedCampaignId,
      name: `${payload.category.replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase())}-${matchedCampaignId.toUpperCase()}`,
      primaryCategory: payload.category,
      confidenceScore,
      gnnExperimentalScore: Math.round(confidenceScore * 1000) / 10,
      confidenceState,
      status: corroborated ? 'active' : 'emerging',
      firstSeen: previousCampaign && previousCampaign.firstSeen < payload.timestamp
        ? previousCampaign.firstSeen
        : payload.timestamp,
      lastSeen: previousCampaign && previousCampaign.lastSeen > payload.timestamp
        ? previousCampaign.lastSeen
        : payload.timestamp,
      iocHashes,
      evidence: mergedEvidence,
      ...(sectors.length > 0 ? { targetedSectors: sectors } : {}),
      ...(techniques.length > 0 ? { mitreTechniques: techniques } : {}),
      graph: { nodes, edges },
    });

    this.campaigns.set(campaign.campaignId, campaign);

    const warning = corroborated ? this.buildOrUpdateWarning(campaign) : null;
    return { ioc, campaign, warning, confidenceState };
  }

  private buildOrUpdateWarning(campaign: CampaignRecord): WarningRecord {
    const sectors = campaign.targetedSectors ?? [];
    const nonOther = sectors.filter((s) => s !== 'other');
    const targetSector =
      nonOther.length === 1 ? (nonOther[0] as WarningRecord['targetSector']) : 'all';

    const warning = this.validator.assertWarning({
      warningId: `warn-${campaign.campaignId}`,
      campaignId: campaign.campaignId,
      severity: campaign.confidenceScore >= 0.85 ? 'high' : 'medium',
      confidenceState: campaign.confidenceState,
      targetSector,
      title: `${campaign.name} — Corroborated ${campaign.primaryCategory.replaceAll('_', ' ')} activity`,
      summary: `Correlated ${campaign.iocHashes.length} indicator(s). ${campaign.evidence[0]?.summary ?? ''}`.trim(),
      iocHashes: campaign.iocHashes,
      recommendedMitigations:
        MITIGATIONS_BY_CATEGORY[campaign.primaryCategory] ?? [
          'Review correlated indicators in perimeter DNS, proxy, and SIEM telemetry',
        ],
      zkVerified: true,
      issuedAt: new Date().toISOString(),
    });
    this.warnings.set(warning.warningId, warning);
    return warning;
  }
}

export function createAiEngineAdapter(
  config: BackendConfig,
  validator: StageSchemaValidator
): AiEngineAdapter {
  if (config.aiEngineMode === 'live') {
    return new LiveAiEngineAdapter(config.aiEngineUrl, config.aiEngineTimeoutMs, validator);
  }
  return new MockAiEngineAdapter(validator);
}
