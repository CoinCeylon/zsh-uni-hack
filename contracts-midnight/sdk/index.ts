export { CyberShieldMidnightClient } from './client.js';
export { FileSystemZkConfigProvider } from './zkConfigProvider.js';
export type { CyberShieldCircuitId } from './zkConfigProvider.js';
export {
  ConsortiumMerkleTree,
  MERKLE_DEPTH,
  MAX_CONSORTIUM_MEMBERS,
  bytesToHex,
  computeAdminCommitmentBytes,
  computeAdminCommitmentHex,
  computeMemberLeafBytes,
  computeMemberLeafHex,
  computeNullifierBytes,
  domainTag32,
  hashCanonicalIoc,
  hashMerklePair,
  hexToBytes32,
} from './merkle.js';
export type {
  CyberShieldPrivateState,
  MembershipUpdateResult,
  MerkleProofPath,
  MidnightClientConfig,
  SubmissionRecord,
  SubmissionStatus,
  ThreatProofRequest,
  ThreatProofResult,
  VerifyThreatProofRequest,
  VerifyThreatProofResult,
} from './types.js';
export { provePreviewReport } from './preview.js';
export { computePreviewReportCommitment, parsePreviewReportEnvelope } from './report-envelope.js';
