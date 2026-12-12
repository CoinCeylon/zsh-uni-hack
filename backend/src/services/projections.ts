import { createHash } from 'node:crypto';
import type { StoredCampaign } from '../db/repositories.js';
import { toHourlyTimeWindow } from '../schemas/canonicalizer.js';
import type {
  AccountDto,
  AccountRecord,
  CampaignDto,
  DisplaySector,
  EvidenceDto,
  IndicatorDto,
  InternalSector,
  IocRecord,
  ReceiptDto,
  StoredReceipt,
  StoredSubmission,
  StoredWarning,
  SubmissionDto,
  WarningDto,
  WarningSectorDisplay,
  WarningSectorInternal,
  WorkspaceSummaryDto,
} from '../types/domain.js';

const INTERNAL_TO_DISPLAY_SECTOR: Record<InternalSector, DisplaySector> = {
  banking: 'Banking',
  telecom: 'Telecom',
  healthcare: 'Healthcare',
  government: 'Government',
  energy: 'Energy',
  enterprise: 'Enterprise',
  other: 'Other',
};

const DISPLAY_TO_INTERNAL_SECTOR: Record<DisplaySector, InternalSector> = {
  Banking: 'banking',
  Telecom: 'telecom',
  Healthcare: 'healthcare',
  Government: 'government',
  Energy: 'energy',
  Enterprise: 'enterprise',
  Other: 'other',
};

export function toDisplaySector(sector: InternalSector): DisplaySector {
  return INTERNAL_TO_DISPLAY_SECTOR[sector];
}

export function toInternalSector(sector: DisplaySector): InternalSector {
  return DISPLAY_TO_INTERNAL_SECTOR[sector];
}

export function toWarningDisplaySector(sector: WarningSectorInternal): WarningSectorDisplay {
  return sector === 'all' ? 'All sectors' : INTERNAL_TO_DISPLAY_SECTOR[sector];
}

export function resolveCampaignDisplaySector(
  targetedSectors: readonly InternalSector[] | undefined
): WarningSectorDisplay {
  const unique = Array.from(new Set(targetedSectors ?? []));
  if (unique.length === 1) {
    return INTERNAL_TO_DISPLAY_SECTOR[unique[0]!];
  }
  return 'All sectors';
}

export function projectAccount(account: Readonly<AccountRecord>): AccountDto {
  return {
    username: account.username,
    displayName: account.displayName,
    email: account.email,
    role: account.role,
    sector: account.sector,
    ...(account.firstLogin ? { firstLogin: true } : {}),
    ...(account.demo ? { demo: true } : {}),
  };
}

export function projectSubmission(submission: Readonly<StoredSubmission>): SubmissionDto {
  return {
    id: submission.submissionId,
    stage: submission.status,
    timeWindow: submission.timeWindow,
    ...(submission.status === 'REJECTED'
      ? { proofVerified: false }
      : submission.verified
        ? { proofVerified: true }
        : {}),
    ...(submission.failureReason ? { failureReason: submission.failureReason } : {}),
    ...(submission.retrying ? { retrying: true } : {}),
    ...(submission.campaignId ? { campaignId: submission.campaignId } : {}),
    ...(submission.receiptId ? { receiptId: submission.receiptId } : {}),
  };
}

export function projectReceipt(receipt: Readonly<StoredReceipt>): ReceiptDto {
  return {
    id: receipt.receiptId,
    txHash: receipt.txHash,
    commitment: receipt.iocCommitment,
    timeWindow: receipt.timeWindow,
    ...(receipt.isDemo ? { demo: true } : {}),
  };
}

export function projectIndicator(
  ioc: Readonly<IocRecord>,
  campaignId?: string
): IndicatorDto {
  return {
    type: ioc.iocType,
    category: ioc.category,
    value: ioc.canonicalValue,
    detectedAt: toHourlyTimeWindow(ioc.timestamp),
    ...(ioc.targetSector ? { sector: toDisplaySector(ioc.targetSector) } : {}),
    ...(ioc.mitreTechniques && ioc.mitreTechniques.length > 0
      ? { techniques: [...ioc.mitreTechniques] }
      : {}),
    hash: ioc.iocHash,
    ...(campaignId ? { campaignId } : {}),
    corroboration: ioc.corroborationCount,
    confidence: ioc.confidenceState,
  };
}

export function projectCampaign(
  campaign: Readonly<StoredCampaign>,
  indicators: readonly IndicatorDto[],
  scopedMeta?: {
    readonly zkVerified?: boolean;
    readonly transactions?: readonly { readonly txHash: string; readonly demo?: boolean }[];
  }
): CampaignDto {
  const evidence: EvidenceDto[] = campaign.evidence.map((item, idx) => {
    const idHash = createHash('sha256')
      .update(`${campaign.campaignId}:${idx}:${item.relation}:${item.summary}`)
      .digest('hex')
      .slice(0, 10);
    return {
      id: `ev-${idHash}`,
      relation: item.relation,
      summary: item.summary,
      weight: item.weight,
    };
  });

  const graph = campaign.graph
    ? {
        nodes: campaign.graph.nodes.map((node) => ({
          id: node.id,
          label: node.label,
          type: node.type,
        })),
        edges: campaign.graph.edges.map((edge, idx) => {
          const matchedEvidence =
            evidence.find((ev) => ev.relation === edge.relation) ?? evidence[0];
          const edgeHash = createHash('sha256')
            .update(`${campaign.campaignId}:${idx}:${edge.source}:${edge.target}:${edge.relation}`)
            .digest('hex')
            .slice(0, 10);
          return {
            id: `edge-${edgeHash}`,
            source: edge.source,
            target: edge.target,
            ...(matchedEvidence ? { evidenceId: matchedEvidence.id } : {}),
          };
        }),
      }
    : undefined;

  return {
    id: campaign.campaignId,
    name: campaign.name,
    category: campaign.primaryCategory,
    summary: campaign.summary,
    confidence: campaign.confidenceState,
    score: campaign.confidenceScore,
    firstSeen: campaign.firstSeen,
    lastSeen: campaign.lastSeen,
    sector: campaign.displaySector,
    indicators: [...indicators],
    evidence,
    ...(scopedMeta?.zkVerified !== undefined ? { zkVerified: scopedMeta.zkVerified } : {}),
    ...(scopedMeta?.transactions && scopedMeta.transactions.length > 0
      ? { transactions: [...scopedMeta.transactions] }
      : {}),
    ...(graph ? { graph } : {}),
  };
}

export function projectWarning(warning: Readonly<StoredWarning>): WarningDto {
  return {
    id: warning.warningId,
    title: warning.title,
    summary: warning.summary,
    sector: toWarningDisplaySector(warning.targetSector),
    severity: warning.severity,
    confidence: warning.confidenceState,
    issuedAt: warning.issuedAt,
    ...(warning.expiresAt ? { expiresAt: warning.expiresAt } : {}),
    campaignId: warning.campaignId,
    mitigations: [...warning.recommendedMitigations],
    ...(warning.zkVerified !== undefined ? { proofVerified: warning.zkVerified } : {}),
    ...(warning.receiptId ? { receiptId: warning.receiptId } : {}),
  };
}

export function projectWorkspaceSummary(
  warnings: readonly WarningDto[],
  campaigns: readonly CampaignDto[],
  nowMs = Date.now()
): WorkspaceSummaryDto {
  const volume = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(nowMs - (6 - index) * 86_400_000);
    const dayKey = date.toISOString().slice(0, 10);
    const dayRecords = warnings.filter((w) => w.issuedAt.slice(0, 10) === dayKey);
    const high = dayRecords.filter((w) => w.severity === 'high' || w.severity === 'critical').length;
    return {
      day: date.toLocaleDateString('en', { weekday: 'short', timeZone: 'UTC' }),
      high,
      other: dayRecords.length - high,
    };
  });

  return {
    warnings: [...warnings],
    campaigns: [...campaigns],
    volume,
    counts: {
      warnings: warnings.length,
      critical: warnings.filter((w) => w.severity === 'critical').length,
      campaigns: campaigns.length,
      verified: warnings.filter((w) => w.proofVerified === true).length,
    },
  };
}
