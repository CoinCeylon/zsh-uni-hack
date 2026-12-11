export const sectors = ['Banking', 'Telecom', 'Healthcare', 'Government', 'Energy', 'Enterprise', 'Other'] as const;
export const indicatorTypes = ['domain', 'ip', 'url', 'file_hash', 'email_pattern', 'asn', 'other'] as const;
export const categories = ['phishing', 'malware', 'c2', 'ransomware', 'credential_stuffing', 'ddos', 'other'] as const;
export const stages = ['RECEIVED', 'VALIDATED', 'PRIVACY_VERIFIED', 'ANCHORED', 'CORRELATED', 'PUBLISHED'] as const;

export type Sector = typeof sectors[number];
export type Role = 'analyst' | 'admin';
export type Severity = 'critical' | 'high' | 'medium' | 'low';
export type Confidence = 'unverified' | 'corroborated' | 'validated';

export type Account = {
  username: string;
  displayName: string;
  email: string;
  role: Role;
  sector: Sector;
  firstLogin?: boolean;
  demo?: boolean;
};
export type IndicatorInput = {
  type: typeof indicatorTypes[number];
  category: typeof categories[number];
  value: string;
  detectedAt: string;
  sector?: Sector;
  techniques?: string[];
};
export type Indicator = IndicatorInput & { hash: string; campaignId?: string; corroboration: number; confidence: Confidence };
export type Evidence = { id: string; relation: string; summary: string; weight: number };
export type Receipt = { id: string; txHash: string; commitment: string; timeWindow: string; demo?: boolean };
export type Campaign = {
  id: string;
  name: string;
  category: string;
  summary: string;
  confidence: Confidence;
  score: number;
  firstSeen: string;
  lastSeen: string;
  sector: Sector | 'All sectors';
  indicators: Indicator[];
  evidence: Evidence[];
  zkVerified?: boolean;
  transactions?: Pick<Receipt, 'txHash' | 'demo'>[];
  graph?: { nodes: { id: string; label: string; type: string }[]; edges: { id: string; source: string; target: string; evidenceId?: string }[] };
};
export type Warning = {
  id: string;
  title: string;
  summary: string;
  sector: Sector | 'All sectors';
  severity: Severity;
  confidence: Confidence;
  issuedAt: string;
  expiresAt?: string;
  campaignId: string;
  mitigations: string[];
  proofVerified?: boolean;
  receiptId?: string;
};
export type Submission = {
  id: string;
  stage: typeof stages[number] | 'REJECTED';
  timeWindow: string;
  proofVerified?: boolean;
  failureReason?: string;
  retrying?: boolean;
  campaignId?: string;
  receiptId?: string;
};
export type Activity = { id: string; kind: 'Account' | 'Submission' | 'Warning'; description: string; at: string; reference?: string };
export type WorkspaceSummary = {
  warnings: Warning[];
  campaigns: Campaign[];
  volume: { day: string; high: number; other: number }[];
  counts: { warnings: number; critical: number; campaigns: number; verified: number };
};
