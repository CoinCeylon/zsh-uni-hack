import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT, type BackendConfig } from '../config/env.js';
import type { IntelligenceRepository } from '../db/repositories.js';
import type { ThreatCategory } from '../types/domain.js';

export const CATEGORY_TO_CODE: Record<ThreatCategory, number> = {
  phishing: 1,
  malware: 2,
  c2: 3,
  ransomware: 4,
  credential_stuffing: 5,
  ddos: 6,
  other: 7,
};

export interface MidnightVerificationInput {
  readonly proof: string;
  readonly canonicalIocHash: string;
  readonly category: ThreatCategory;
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
  readonly proofServerReachable?: boolean;
  readonly contractAddress?: string;
  readonly merkleRoot?: string;
}

export interface MidnightVerifier {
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

const DEMO_ORG_SALTS: Record<'Bank A' | 'Telco B' | 'Hospital C', string> = {
  'Bank A': 'aa'.repeat(32),
  'Telco B': 'bb'.repeat(32),
  'Hospital C': 'cc'.repeat(32),
};

interface SerializedZkProofPayload {
  readonly version: string;
  readonly merkleRoot: string;
  readonly canonicalIocHash: string;
  readonly categoryCode: number;
  readonly zkNullifier: string;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function decodeSerializedZkProof(proof: string): SerializedZkProofPayload | undefined {
  try {
    const raw = Buffer.from(proof, 'base64').toString('utf8');
    const parsed = JSON.parse(raw) as Partial<SerializedZkProofPayload>;
    if (
      parsed.version === 'cybershield-midnight-v1' &&
      typeof parsed.merkleRoot === 'string' &&
      /^[a-fA-F0-9]{64}$/.test(parsed.merkleRoot) &&
      typeof parsed.zkNullifier === 'string' &&
      /^[a-fA-F0-9]{64}$/.test(parsed.zkNullifier) &&
      typeof parsed.canonicalIocHash === 'string' &&
      typeof parsed.categoryCode === 'number'
    ) {
      return parsed as SerializedZkProofPayload;
    }
  } catch {
    return undefined;
  }
  return undefined;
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

interface MidnightSdkModule {
  computeMemberLeafHex(secretHex: string): string;
  CyberShieldMidnightClient: {
    create(config: {
      adminSecretHex: string;
      contractAddress?: string;
      initialMemberSecretsHex?: string[];
      initialMemberLeavesHex?: string[];
      proofServerUrl?: string;
    }): Promise<MidnightSdkClient>;
  };
}

interface MidnightSdkClient {
  getContractAddress(): string;
  getMembersRoot(): string;
  getActiveEpoch(): bigint;
  checkProofServerHealth(): Promise<boolean>;
  generateThreatProof(request: {
    memberSecretHex: string;
    canonicalIocHash: string;
    categoryCode: number;
  }): Promise<{
    zkProof: string;
    zkNullifier: string;
    merkleRoot: string;
    provingMode: 'proof-server';
  }>;
  verifyThreatProof(request: {
    zkProof: string;
    zkNullifier: string;
    merkleRoot: string;
    canonicalIocHash: string;
    categoryCode: number;
  }): Promise<{ verified: boolean; reason?: string }>;
}

export class LiveMidnightVerifier implements MidnightVerifier {
  private constructor(
    private readonly repo: IntelligenceRepository,
    private client: MidnightSdkClient,
    private readonly rebuild: (leaves: string[], address: string) => Promise<MidnightSdkClient>
  ) {}

  static async create(
    config: BackendConfig,
    repo: IntelligenceRepository
  ): Promise<LiveMidnightVerifier> {
    const sdkEntry = resolve(REPO_ROOT, 'contracts-midnight/dist/sdk/index.js');
    if (!existsSync(sdkEntry)) {
      throw new Error(
        `Compiled Midnight SDK not found at ${sdkEntry}. Run npm run compile && npm run build in contracts-midnight.`
      );
    }

    const sdk = (await import(pathToFileURL(sdkEntry).href)) as MidnightSdkModule;
    const adminSecretHex =
      config.midnightAdminSecret && /^[a-fA-F0-9]{64}$/.test(config.midnightAdminSecret)
        ? config.midnightAdminSecret
        : randomBytes(32).toString('hex');

    const persisted = repo.getMidnightState();
    const demoLeaves = new Set(Object.values(DEMO_ORG_SALTS).map(sdk.computeMemberLeafHex));
    const initialLeaves = persisted && persisted.merkleRoot !== MOCK_ROOT
      ? persisted.memberLeaves
      : config.midnightMemberSecrets.map(sdk.computeMemberLeafHex);
    const leaves = initialLeaves.filter((leaf) => !demoLeaves.has(leaf));
    const contractAddress = repo.getMidnightContractAddress();
    const client = await sdk.CyberShieldMidnightClient.create({
      adminSecretHex,
      initialMemberLeavesHex: leaves,
      contractAddress,
      proofServerUrl: config.midnightProofServerUrl,
    });

    repo.transaction(() => {
      if (!contractAddress) repo.saveMidnightContractAddress(client.getContractAddress());
      if (persisted?.merkleRoot !== client.getMembersRoot()) {
        repo.saveMidnightState({
          merkleRoot: client.getMembersRoot(),
          activeEpoch: persisted ? persisted.activeEpoch + 1 : Number(client.getActiveEpoch()),
          memberLeaves: leaves,
          updatedAt: new Date().toISOString(),
        });
      }
    });

    return new LiveMidnightVerifier(repo, client, (leaves, address) => sdk.CyberShieldMidnightClient.create({
      adminSecretHex, initialMemberLeavesHex: leaves, contractAddress: address, proofServerUrl: config.midnightProofServerUrl,
    }));
  }

  async prepareMembership(leaves: string[]) {
    const client = await this.rebuild(leaves, this.client.getContractAddress());
    return { root: client.getMembersRoot(), activate: () => { this.client = client; } };
  }

  isDuplicateProofOrNullifier(proof: string, _canonicalIocHash: string): boolean {
    const decoded = decodeSerializedZkProof(proof);
    if (!decoded) return false;
    return this.repo.hasNullifier(decoded.zkNullifier.toLowerCase());
  }

  async verifySubmissionProof(
    input: MidnightVerificationInput
  ): Promise<MidnightVerificationResult> {
    const decoded = decodeSerializedZkProof(input.proof);
    const activeRoot = this.client.getMembersRoot();
    if (!decoded) {
      return {
        verified: false,
        zkNullifier: '0'.repeat(64),
        merkleRoot: activeRoot,
        zkProof: input.proof,
        reason: 'Malformed Midnight ZK proof payload',
      };
    }

    const nullifier = decoded.zkNullifier.toLowerCase();
    if (this.repo.hasNullifier(nullifier)) {
      return {
        verified: false,
        zkNullifier: nullifier,
        merkleRoot: decoded.merkleRoot,
        zkProof: input.proof,
        reason: 'Duplicate submission: zkNullifier already used for this IOC',
      };
    }

    const categoryCode = CATEGORY_TO_CODE[input.category];
    const verification = await this.client.verifyThreatProof({
      zkProof: input.proof,
      zkNullifier: nullifier,
      merkleRoot: decoded.merkleRoot,
      canonicalIocHash: input.canonicalIocHash,
      categoryCode,
    });

    if (!verification.verified) {
      return {
        verified: false,
        zkNullifier: nullifier,
        merkleRoot: decoded.merkleRoot,
        zkProof: input.proof,
        reason: verification.reason ?? 'Midnight ZK proof verification failed',
      };
    }

    if (decoded.merkleRoot !== this.client.getMembersRoot()) {
      return {
        verified: false,
        zkNullifier: nullifier,
        merkleRoot: decoded.merkleRoot,
        zkProof: input.proof,
        reason: 'Consortium membership changed. Generate a new proof against the current root.',
      };
    }

    const recorded = this.repo.recordNullifier(nullifier, input.canonicalIocHash, decoded.merkleRoot);
    if (!recorded) {
      return {
        verified: false,
        zkNullifier: nullifier,
        merkleRoot: decoded.merkleRoot,
        zkProof: input.proof,
        reason: 'Duplicate submission: zkNullifier already used for this IOC',
      };
    }

    return {
      verified: true,
      zkNullifier: nullifier,
      merkleRoot: decoded.merkleRoot,
      zkProof: input.proof,
    };
  }

  async generateDemoProof(input: {
    readonly org: 'Bank A' | 'Telco B' | 'Hospital C';
    readonly canonicalIocHash: string;
    readonly category: ThreatCategory;
  }): Promise<{ readonly proof: string; readonly zkNullifier: string; readonly merkleRoot: string }> {
    const result = await this.client.generateThreatProof({
      memberSecretHex: DEMO_ORG_SALTS[input.org],
      canonicalIocHash: input.canonicalIocHash,
      categoryCode: CATEGORY_TO_CODE[input.category],
    });
    return {
      proof: result.zkProof,
      zkNullifier: result.zkNullifier,
      merkleRoot: result.merkleRoot,
    };
  }

  async checkHealth(): Promise<MidnightHealthStatus> {
    const proofServerReachable = await this.client.checkProofServerHealth();
    return {
      status: proofServerReachable ? 'ok' : 'unavailable',
      mode: 'live',
      proofServerReachable,
      contractAddress: this.client.getContractAddress(),
      merkleRoot: this.client.getMembersRoot(),
    };
  }
}

export async function createMidnightVerifier(
  config: BackendConfig,
  repo: IntelligenceRepository
): Promise<MidnightVerifier> {
  if (config.midnightMode === 'live') {
    return LiveMidnightVerifier.create(config, repo);
  }
  return new MockMidnightVerifier(repo);
}
