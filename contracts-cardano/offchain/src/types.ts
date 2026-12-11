/** Shared category vocabulary from schemas/receipt.schema.json. */
export const THREAT_CATEGORIES = [
  'phishing', 'malware', 'c2', 'ransomware', 'credential_stuffing', 'ddos', 'other',
] as const;

export type ThreatCategory = typeof THREAT_CATEGORIES[number];

/** Accepted only from the backend after Midnight proof verification. */
export interface AnchorCommitmentInput {
  readonly submissionId: string;
  readonly iocHash: string;
  readonly category: ThreatCategory;
  readonly zkNullifier: string;
  readonly timestamp: string;
}

/** The exact information encoded in the Cardano output datum. */
export interface CommitmentDatum {
  readonly iocCommitment: string;
  readonly category: ThreatCategory;
  readonly timeWindowSeconds: number;
  readonly zkNullifier: string;
}

/** Safe normalized transaction intent, without raw IOC, salt or proof. */
export interface PreparedCommitment extends CommitmentDatum {
  readonly submissionId: string;
  readonly timeWindow: string;
}

export interface AnchoringReceipt {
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
