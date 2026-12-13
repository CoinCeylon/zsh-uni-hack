export interface MidnightClientConfig {
  /** Shared public circuit address for separately running provers and verifiers. */
  contractAddress?: string;
  /** 64-char hex admin secret used to authorize membership root updates. */
  adminSecretHex: string;
  /** Optional initial consortium member secrets (64-char hex each) to register at genesis. */
  initialMemberSecretsHex?: string[];
  /** Optional initial consortium member leaf commitments (64-char hex each). */
  initialMemberLeavesHex?: string[];
  /** URL of the local Midnight Proof Server (default: http://localhost:6300). */
  proofServerUrl?: string;
}

export interface MerkleProofPath {
  /** Depth-4 sibling hashes (each 32 bytes). */
  siblings: Uint8Array[];
  /** Depth-4 direction flags (false = current is left child, true = current is right child). */
  directions: boolean[];
  /** Hex-encoded Merkle root at the time the path was computed. */
  rootHex: string;
}

export interface ThreatProofRequest {
  /** 64-char hex private member secret (never leaves the prover). */
  memberSecretHex: string;
  /** 64-char hex SHA-256 of the canonicalized IOC. */
  canonicalIocHash: string;
  /** Numeric threat category code (0-255). */
  categoryCode: number;
}

export interface ThreatProofResult {
  /** Serialized Midnight ZK proof artifact containing real Proof Server SNARK bytes. */
  zkProof: string;
  /** 64-char hex domain-separated nullifier. */
  zkNullifier: string;
  /** 64-char hex active consortium Merkle root used for the proof. */
  merkleRoot: string;
  /** Proof generation backend (always 'proof-server'). */
  provingMode: 'proof-server';
}

export interface VerifyThreatProofRequest {
  zkProof: string;
  zkNullifier: string;
  merkleRoot: string;
  canonicalIocHash: string;
  categoryCode: number;
}

export interface VerifyThreatProofResult {
  verified: boolean;
  reason?: string;
}

export interface MembershipUpdateResult {
  merkleRoot: string;
  epoch: bigint;
}

export type SubmissionStatus =
  | 'RECEIVED'
  | 'VALIDATED'
  | 'PRIVACY_VERIFIED'
  | 'CORRELATED'
  | 'ANCHORED'
  | 'PUBLISHED'
  | 'REJECTED';

export interface SubmissionRecord {
  submissionId: string;
  iocHash: string;
  zkProof: string;
  zkNullifier: string;
  merkleRoot: string;
  verified: boolean;
  status: SubmissionStatus;
  failureReason?: string;
  submittedAt: string;
}

export interface CyberShieldPrivateState {
  adminSecret: Uint8Array;
  memberSecret: Uint8Array;
  merkleSiblings: Uint8Array[];
  merkleDirections: boolean[];
}
