export const DISPLAY_SECTORS = [
  'Banking',
  'Telecom',
  'Healthcare',
  'Government',
  'Energy',
  'Enterprise',
  'Other',
] as const;

export const INTERNAL_SECTORS = [
  'banking',
  'telecom',
  'healthcare',
  'government',
  'energy',
  'enterprise',
  'other',
] as const;

export const INDICATOR_TYPES = [
  'domain',
  'ip',
  'url',
  'file_hash',
  'email_pattern',
  'asn',
  'other',
] as const;

export const THREAT_CATEGORIES = [
  'phishing',
  'malware',
  'c2',
  'ransomware',
  'credential_stuffing',
  'ddos',
  'other',
] as const;

export const WORKFLOW_STAGES = [
  'RECEIVED',
  'VALIDATED',
  'PRIVACY_VERIFIED',
  'CORRELATED',
  'ANCHORED',
  'PUBLISHED',
] as const;

export type DisplaySector = (typeof DISPLAY_SECTORS)[number];
export type InternalSector = (typeof INTERNAL_SECTORS)[number];
export type IndicatorType = (typeof INDICATOR_TYPES)[number];
export type ThreatCategory = (typeof THREAT_CATEGORIES)[number];
export type WorkflowStage = (typeof WORKFLOW_STAGES)[number];
export type SubmissionStatus = WorkflowStage | 'REJECTED';
export type ConfidenceState = 'unverified' | 'corroborated' | 'validated';
export type Severity = 'critical' | 'high' | 'medium' | 'low';
export type Role = 'analyst' | 'admin';
export type WarningSectorDisplay = DisplaySector | 'All sectors';
export type WarningSectorInternal = Exclude<InternalSector, 'other'> | 'all';

export interface AccountRecord {
  readonly username: string;
  readonly displayName: string;
  readonly email: string;
  readonly role: Role;
  readonly sector: DisplaySector;
  readonly passwordHash: string;
  readonly salt: string;
  readonly firstLogin: boolean;
  readonly invitationTokenHash?: string;
  readonly invitationExpiresAt?: number;
  readonly demo?: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AccountDto {
  readonly username: string;
  readonly displayName: string;
  readonly email: string;
  readonly role: Role;
  readonly sector: DisplaySector;
  readonly firstLogin?: boolean;
  readonly demo?: boolean;
}

export interface InvitationPreviewDto {
  readonly invitation: string;
  readonly initialPassword: string;
  readonly username: string;
  readonly email: string;
}

export interface IocRecord {
  readonly iocHash: string;
  readonly iocType: IndicatorType;
  readonly canonicalValue: string;
  readonly category: ThreatCategory;
  readonly targetSector?: InternalSector;
  readonly mitreTechniques?: string[];
  readonly confidenceState: ConfidenceState;
  readonly corroborationCount: number;
  readonly timestamp: string;
}

export interface AiReplayPayload {
  readonly rawValue: string;
  readonly iocType: IndicatorType;
  readonly category: ThreatCategory;
  readonly timestamp: string;
  readonly targetSector: InternalSector | null;
  readonly mitreTechniques: string[];
  readonly ip?: string | null;
  readonly asn?: string | null;
  readonly tlsCertFingerprint?: string | null;
}

export interface SubmissionRecord {
  readonly submissionId: string;
  readonly iocHash: string;
  readonly zkProof: string;
  readonly zkNullifier: string;
  readonly merkleRoot: string;
  readonly verified: boolean;
  readonly status: SubmissionStatus;
  readonly failureReason?: string;
  readonly submittedAt: string;
}

export interface StoredSubmission extends SubmissionRecord {
  readonly trackingTokenHash: string;
  readonly retrying: boolean;
  readonly retryCount: number;
  readonly nextRetryAt?: string;
  readonly timeWindow: string;
  readonly originalTimestamp: string;
  readonly campaignId?: string;
  readonly receiptId?: string;
  readonly updatedAt: string;
}

export interface ReceiptRecord {
  readonly receiptId: string;
  readonly submissionId: string;
  readonly iocCommitment: string;
  readonly category: ThreatCategory;
  readonly timeWindow: string;
  readonly zkNullifier: string;
  readonly txHash: string;
  readonly explorerUrl?: string;
  readonly anchoredAt: string;
}

export interface StoredReceipt extends ReceiptRecord {
  readonly isDemo: boolean;
}

export interface CampaignEvidenceItem {
  readonly relation:
    | 'shared_asn'
    | 'shared_ip'
    | 'similar_domain'
    | 'shared_certificate'
    | 'external_feed_match'
    | 'co_occurring_ttp';
  readonly summary: string;
  readonly weight: number;
}

export interface CampaignGraphNode {
  readonly id: string;
  readonly type: 'ioc' | 'campaign' | 'sector' | 'infrastructure';
  readonly label: string;
  readonly confidenceScore?: number;
}

export interface CampaignGraphEdge {
  readonly source: string;
  readonly target: string;
  readonly relation:
    | 'belongs_to'
    | 'shared_asn'
    | 'shared_ip'
    | 'similar_domain'
    | 'shared_certificate'
    | 'external_feed_match'
    | 'targets_sector';
  readonly weight?: number;
}

export interface CampaignRecord {
  readonly campaignId: string;
  readonly name: string;
  readonly primaryCategory: ThreatCategory;
  readonly confidenceScore: number;
  readonly gnnExperimentalScore?: number;
  readonly confidenceState: ConfidenceState;
  readonly status: 'emerging' | 'active' | 'monitoring' | 'mitigated';
  readonly firstSeen: string;
  readonly lastSeen: string;
  readonly iocHashes: string[];
  readonly evidence: CampaignEvidenceItem[];
  readonly targetedSectors?: InternalSector[];
  readonly mitreTechniques?: string[];
  readonly graph?: {
    readonly nodes: CampaignGraphNode[];
    readonly edges: CampaignGraphEdge[];
  };
}

export interface WarningRecord {
  readonly warningId: string;
  readonly campaignId: string;
  readonly severity: Severity;
  readonly confidenceState: ConfidenceState;
  readonly targetSector: WarningSectorInternal;
  readonly title: string;
  readonly summary: string;
  readonly iocHashes: string[];
  readonly recommendedMitigations: string[];
  readonly cardanoTxHashes?: string[];
  readonly zkVerified?: boolean;
  readonly issuedAt: string;
  readonly expiresAt?: string;
}

export interface StoredWarning extends WarningRecord {
  readonly receiptId?: string;
}

export interface SubmissionAcceptedDto {
  readonly id: string;
  readonly stage: 'RECEIVED';
  readonly trackingToken: string;
}

export interface SubmissionDto {
  readonly id: string;
  readonly stage: SubmissionStatus;
  readonly timeWindow: string;
  readonly proofVerified?: boolean;
  readonly failureReason?: string;
  readonly retrying?: boolean;
  readonly campaignId?: string;
  readonly receiptId?: string;
}

export interface IndicatorDto {
  readonly type: IndicatorType;
  readonly category: ThreatCategory;
  readonly value: string;
  readonly detectedAt: string;
  readonly sector?: DisplaySector;
  readonly techniques?: string[];
  readonly hash: string;
  readonly campaignId?: string;
  readonly corroboration: number;
  readonly confidence: ConfidenceState;
}

export interface EvidenceDto {
  readonly id: string;
  readonly relation: string;
  readonly summary: string;
  readonly weight: number;
}

export interface CampaignDto {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly summary: string;
  readonly confidence: ConfidenceState;
  readonly score: number;
  readonly firstSeen: string;
  readonly lastSeen: string;
  readonly sector: WarningSectorDisplay;
  readonly indicators: IndicatorDto[];
  readonly evidence: EvidenceDto[];
  readonly zkVerified?: boolean;
  readonly transactions?: { readonly txHash: string; readonly demo?: boolean }[];
  readonly graph?: {
    readonly nodes: { readonly id: string; readonly label: string; readonly type: string }[];
    readonly edges: {
      readonly id: string;
      readonly source: string;
      readonly target: string;
      readonly evidenceId?: string;
    }[];
  };
}

export interface ReceiptDto {
  readonly id: string;
  readonly txHash: string;
  readonly commitment: string;
  readonly timeWindow: string;
  readonly demo?: boolean;
}

export interface WarningDto {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly sector: WarningSectorDisplay;
  readonly severity: Severity;
  readonly confidence: ConfidenceState;
  readonly issuedAt: string;
  readonly expiresAt?: string;
  readonly campaignId: string;
  readonly mitigations: string[];
  readonly proofVerified?: boolean;
  readonly receiptId?: string;
}

export interface ActivityDto {
  readonly id: string;
  readonly kind: 'Account' | 'Submission' | 'Warning';
  readonly description: string;
  readonly at: string;
  readonly reference?: string;
}

export interface WorkspaceSummaryDto {
  readonly warnings: WarningDto[];
  readonly campaigns: CampaignDto[];
  readonly volume: { readonly day: string; readonly high: number; readonly other: number }[];
  readonly counts: {
    readonly warnings: number;
    readonly critical: number;
    readonly campaigns: number;
    readonly verified: number;
  };
}
