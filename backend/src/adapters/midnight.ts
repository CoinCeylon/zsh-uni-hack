import { createHash } from 'node:crypto';
import type { BackendConfig } from '../config/env.js';
import type { IntelligenceRepository } from '../db/repositories.js';
import type { ThreatCategory } from '../types/domain.js';

import { createMidnightPreviewVerifier } from './midnight-preview.js';
import type { PreviewReport } from '../../../contracts-midnight/dist/sdk/report-envelope.js';

export interface MidnightVerificationInput {
  readonly proof: string;
  readonly canonicalIocHash: string;
  readonly category: ThreatCategory;
  readonly report?: PreviewReport;
}

export interface MidnightVerificationResult {
  readonly verified: boolean;
  readonly zkNullifier: string;
  readonly merkleRoot: string;
  readonly zkProof: string;
  readonly reason?: string;
}

export interface MidnightHealthStatus {
  readonly status: 'ok' | 'unavailable';
  readonly mode: 'live' | 'mock';
  readonly network?: 'preview';
  readonly proofServerReachable?: boolean;
  readonly contractAddress?: string;
  readonly merkleRoot?: string;
}

export interface MidnightVerifier {
  shutdown?(): Promise<void>;
  prepareMembership?(leaves: string[]): Promise<{ root: string; activate: () => void }>;
  verifySubmissionProof(input: MidnightVerificationInput): Promise<MidnightVerificationResult>;
  isDuplicateProofOrNullifier(proof: string, canonicalIocHash: string): boolean;
  generateDemoProof(input: {
    readonly org: 'Bank A' | 'Telco B' | 'Hospital C';
    readonly canonicalIocHash: string;
    readonly category: ThreatCategory;
  }): Promise<{ readonly proof: string; readonly zkNullifier: string; readonly merkleRoot: string }>;
  checkHealth(): Promise<MidnightHealthStatus>;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

const MOCK_ROOT = sha256Hex('CYBERSHIELD_MOCK_CONSORTIUM_ROOT_V1');

export class MockMidnightVerifier implements MidnightVerifier {
  private readonly mockRoot = MOCK_ROOT;

  constructor(private readonly repo: IntelligenceRepository) {
    const existing = this.repo.getMidnightState();
    if (!existing) {
      this.repo.saveMidnightState({
        merkleRoot: this.mockRoot,
        activeEpoch: 1,
        memberLeaves: [
          sha256Hex('member:bank-a'),
          sha256Hex('member:telco-b'),
          sha256Hex('member:hospital-c'),
        ],
        updatedAt: new Date().toISOString(),
      });
    }
  }

  private deriveNullifier(proof: string, canonicalIocHash: string): string | undefined {
    if (/^mock:[a-f0-9-]{36}$/i.test(proof)) {
      return sha256Hex(`CYBERSHIELD_MOCK_NULLIFIER_V1:${proof}`);
    }
    const orgMatch = /^mock-org:([a-z-]+):([a-f0-9]{64})$/i.exec(proof);
    if (orgMatch) {
      const orgKey = orgMatch[1]!;
      const proofIocHash = orgMatch[2]!.toLowerCase();
      if (proofIocHash !== canonicalIocHash.toLowerCase()) {
        return undefined;
      }
      return sha256Hex(`CYBERSHIELD_SUBMISSION_V1:${orgKey}:${proofIocHash}`);
    }
    return undefined;
  }

  isDuplicateProofOrNullifier(proof: string, canonicalIocHash: string): boolean {
    const nullifier = this.deriveNullifier(proof, canonicalIocHash);
    if (!nullifier) return false;
    return this.repo.hasNullifier(nullifier);
  }

  async verifySubmissionProof(
    input: MidnightVerificationInput
  ): Promise<MidnightVerificationResult> {
    const activeRoot = this.repo.getMidnightState()?.merkleRoot ?? this.mockRoot;
    const nullifier = this.deriveNullifier(input.proof, input.canonicalIocHash);
    if (!nullifier) {
      return {
        verified: false,
        zkNullifier: '0'.repeat(64),
        merkleRoot: activeRoot,
        zkProof: input.proof,
        reason: 'Invalid or malformed Midnight membership proof',
      };
    }

    const recorded = this.repo.recordNullifier(nullifier, input.canonicalIocHash, activeRoot);
    if (!recorded) {
      return {
        verified: false,
        zkNullifier: nullifier,
        merkleRoot: activeRoot,
        zkProof: input.proof,
        reason: 'Duplicate submission: zkNullifier already used for this IOC',
      };
    }

    return {
      verified: true,
      zkNullifier: nullifier,
      merkleRoot: activeRoot,
      zkProof: input.proof,
    };
  }

  async generateDemoProof(input: {
    readonly org: 'Bank A' | 'Telco B' | 'Hospital C';
    readonly canonicalIocHash: string;
    readonly category: ThreatCategory;
  }): Promise<{ readonly proof: string; readonly zkNullifier: string; readonly merkleRoot: string }> {
    const slug = input.org.toLowerCase().replace(/\s+/g, '-');
    const proof = `mock-org:${slug}:${input.canonicalIocHash.toLowerCase()}`;
    const zkNullifier = sha256Hex(
      `CYBERSHIELD_SUBMISSION_V1:${slug}:${input.canonicalIocHash.toLowerCase()}`
    );
    const merkleRoot = this.repo.getMidnightState()?.merkleRoot ?? this.mockRoot;
    return { proof, zkNullifier, merkleRoot };
  }

  async checkHealth(): Promise<MidnightHealthStatus> {
    return {
      status: 'ok',
      mode: 'mock',
      merkleRoot: this.repo.getMidnightState()?.merkleRoot ?? this.mockRoot,
    };
  }
}

export async function createMidnightVerifier(
  config: BackendConfig,
  repo: IntelligenceRepository
): Promise<MidnightVerifier> {
  if (config.midnightMode === 'live') {
    return createMidnightPreviewVerifier(config, repo);
  }
  return new MockMidnightVerifier(repo);
}
