import { createHash, randomUUID } from 'node:crypto';
import * as compactRuntime from '@midnight-ntwrk/compact-runtime';
import { httpClientProvingProvider } from '@midnightntwrk/midnight-js-http-client-proof-provider';
import { Proof } from '@midnightntwrk/midnight-js-protocol/v9';
import {
  Contract,
  ledger,
  type Witnesses,
} from '../managed/cybershield/contract/index.js';
import { FileSystemZkConfigProvider } from './zkConfigProvider.js';
import {
  ConsortiumMerkleTree,
  bytesToHex,
  computeAdminCommitmentBytes,
  computeMemberLeafHex,
  hexToBytes32,
} from './merkle.js';
import type {
  CyberShieldPrivateState,
  MembershipUpdateResult,
  MidnightClientConfig,
  SubmissionRecord,
  ThreatProofRequest,
  ThreatProofResult,
  VerifyThreatProofRequest,
  VerifyThreatProofResult,
} from './types.js';

const ZERO_COIN_PUBLIC_KEY = '00'.repeat(32);

interface SerializedZkProofPayload {
  version: 'cybershield-midnight-v1';
  provingMode: 'proof-server';
  circuitId: 'submitThreatProof';
  merkleRoot: string;
  canonicalIocHash: string;
  categoryCode: number;
  zkNullifier: string;
  transcriptDigest: string;
  snarkProofBase64: string;
}

function emptyPrivateState(): CyberShieldPrivateState {
  return {
    adminSecret: new Uint8Array(32),
    memberSecret: new Uint8Array(32),
    merkleSiblings: [
      new Uint8Array(32),
      new Uint8Array(32),
      new Uint8Array(32),
      new Uint8Array(32),
    ],
    merkleDirections: [false, false, false, false],
  };
}

function createWitnesses(): Witnesses<CyberShieldPrivateState> {
  return {
    localAdminSecret(ctx) {
      return [ctx.privateState, ctx.privateState.adminSecret];
    },
    localMemberSecret(ctx) {
      return [ctx.privateState, ctx.privateState.memberSecret];
    },
    localMerkleSiblings(ctx) {
      return [ctx.privateState, ctx.privateState.merkleSiblings];
    },
    localMerkleDirections(ctx) {
      return [ctx.privateState, ctx.privateState.merkleDirections];
    },
  };
}

function computeTranscriptDigest(
  callTrace: compactRuntime.CallProofData[],
  publicInputs: {
    merkleRoot: string;
    canonicalIocHash: string;
    categoryCode: number;
    zkNullifier: string;
  }
): string {
  const hash = createHash('sha256');
  hash.update(publicInputs.merkleRoot);
  hash.update(publicInputs.canonicalIocHash);
  hash.update(String(publicInputs.categoryCode));
  hash.update(publicInputs.zkNullifier);
  hash.update(String(callTrace.length));
  for (const call of callTrace) {
    hash.update(call.circuitId);
    hash.update(call.contractAddress);
  }
  return hash.digest('hex');
}

/**
 * CyberShield Midnight Privacy SDK.
 *
 * Wraps the compiled `cybershield.compact` contract (`@midnight-ntwrk/compact-runtime`)
 * and the consortium Merkle tree to provide anonymous membership proofs,
 * domain-separated nullifier anti-spam, and member revocation.
 */
export class CyberShieldMidnightClient {
  private readonly contract: Contract<CyberShieldPrivateState>;
  private readonly contractAddress: string;
  private readonly tree: ConsortiumMerkleTree;
  private readonly proofServerUrl: string;
  private readonly zkConfigProvider: FileSystemZkConfigProvider;
  private readonly spentNullifiers: Set<string>;
  private contractState: compactRuntime.ContractState;

  private constructor(params: {
    contract: Contract<CyberShieldPrivateState>;
    contractAddress: string;
    tree: ConsortiumMerkleTree;
    proofServerUrl: string;
    contractState: compactRuntime.ContractState;
  }) {
    this.contract = params.contract;
    this.contractAddress = params.contractAddress;
    this.tree = params.tree;
    this.proofServerUrl = params.proofServerUrl;
    this.zkConfigProvider = new FileSystemZkConfigProvider();
    this.contractState = params.contractState;
    this.spentNullifiers = new Set<string>();
  }

  /**
   * Initialize a CyberShieldMidnightClient with the compiled Compact contract
   * and an initial set of consortium members.
   */
  static async create(config: MidnightClientConfig): Promise<CyberShieldMidnightClient> {
    const adminSecret = hexToBytes32(config.adminSecretHex, 'adminSecretHex');
    const adminCommitment = computeAdminCommitmentBytes(adminSecret);

    const leaves: string[] = [...(config.initialMemberLeavesHex ?? [])];
    for (const secretHex of config.initialMemberSecretsHex ?? []) {
      leaves.push(computeMemberLeafHex(secretHex));
    }

    const tree = new ConsortiumMerkleTree(leaves);
    const contract = new Contract<CyberShieldPrivateState>(createWitnesses());
    const constructorCtx = compactRuntime.createConstructorContext(
      emptyPrivateState(),
      ZERO_COIN_PUBLIC_KEY
    );

    const initResult = await contract.initialState(
      constructorCtx,
      adminCommitment,
      tree.getRootBytes()
    );

    return new CyberShieldMidnightClient({
      contract,
      contractAddress: config.contractAddress ?? compactRuntime.sampleContractAddress(),
      tree,
      proofServerUrl: config.proofServerUrl ?? 'http://localhost:6300',
      contractState: initResult.currentContractState,
    });
  }

  getContractAddress(): string {
    return this.contractAddress;
  }

  /** Return the current active consortium Merkle root (64-char hex). */
  getMembersRoot(): string {
    return bytesToHex(ledger(this.contractState.data).membersRoot);
  }

  /** Return the current monotonic membership epoch from the Midnight ledger. */
  getActiveEpoch(): bigint {
    return ledger(this.contractState.data).activeEpoch;
  }

  /** Check whether the local Midnight Proof Server is reachable. */
  async checkProofServerHealth(): Promise<boolean> {
    try {
      const healthUrl = `${this.proofServerUrl.replace(/\/$/, '')}/health`;
      const response = await fetch(healthUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(1500),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  /** Admin-only: register a new member leaf and update `membersRoot` on-chain. */
  async addMember(
    memberLeafHex: string,
    adminSecretHex: string
  ): Promise<MembershipUpdateResult> {
    const adminSecret = hexToBytes32(adminSecretHex, 'adminSecretHex');
    const cleanLeaf = bytesToHex(hexToBytes32(memberLeafHex, 'memberLeafHex'));

    // Verify admin authorization via the compiled Compact circuit before mutating tree
    const candidateTree = this.cloneTree();
    candidateTree.addMember(cleanLeaf);

    await this.executeRootUpdate(candidateTree.getRootBytes(), adminSecret);
    this.tree.addMember(cleanLeaf);

    return {
      merkleRoot: this.getMembersRoot(),
      epoch: this.getActiveEpoch(),
    };
  }

  /** Admin-only: revoke an existing member leaf and update `membersRoot` on-chain. */
  async revokeMember(
    memberLeafHex: string,
    adminSecretHex: string
  ): Promise<MembershipUpdateResult> {
    const adminSecret = hexToBytes32(adminSecretHex, 'adminSecretHex');
    const cleanLeaf = bytesToHex(hexToBytes32(memberLeafHex, 'memberLeafHex'));

    const candidateTree = this.cloneTree();
    candidateTree.revokeMember(cleanLeaf);

    await this.executeRootUpdate(candidateTree.getRootBytes(), adminSecret);
    this.tree.revokeMember(cleanLeaf);

    return {
      merkleRoot: this.getMembersRoot(),
      epoch: this.getActiveEpoch(),
    };
  }

  private cloneTree(): ConsortiumMerkleTree {
    // Reconstruct a temporary tree with identical slots via root/proof checks
    // Note: ConsortiumMerkleTree is small (16 slots), so we expose a helper if needed.
    // For clean immutability, we copy via internal leaves list:
    const cloned = Object.create(ConsortiumMerkleTree.prototype) as ConsortiumMerkleTree;
    const src = this.tree as unknown as { slots: (Uint8Array | null)[] };
    (cloned as unknown as { slots: (Uint8Array | null)[] }).slots = src.slots.map((s) =>
      s ? new Uint8Array(s) : null
    );
    return cloned;
  }

  private async executeRootUpdate(newRoot: Uint8Array, adminSecret: Uint8Array): Promise<void> {
    const circuitCtx = compactRuntime.createCircuitContext({
      circuitId: 'updateMembersRoot',
      contractAddress: this.contractAddress,
      coinPublicKeyOrZswapState: ZERO_COIN_PUBLIC_KEY,
      contractState: this.contractState,
      privateState: {
        ...emptyPrivateState(),
        adminSecret,
      },
    });

    const result = await this.contract.circuits.updateMembersRoot(circuitCtx, newRoot);

    const nextState = new compactRuntime.ContractState();
    nextState.data = result.context.queryContexts[this.contractAddress].state;
    this.contractState = nextState;
  }

  /**
   * Prover-side: generate a zero-knowledge membership proof and domain-separated
   * nullifier for a canonicalized IOC hash. Private inputs never leave this call.
   */
  async generateThreatProof(request: ThreatProofRequest): Promise<ThreatProofResult> {
    if (!Number.isInteger(request.categoryCode) || request.categoryCode < 0 || request.categoryCode > 255) {
      throw new Error('categoryCode must be an integer between 0 and 255');
    }

    const memberSecret = hexToBytes32(request.memberSecretHex, 'memberSecretHex');
    const iocHashBytes = hexToBytes32(request.canonicalIocHash, 'canonicalIocHash');
    const leafHex = computeMemberLeafHex(request.memberSecretHex);
    const merkleProof = this.tree.getMerkleProof(leafHex);

    const circuitCtx = compactRuntime.createCircuitContext({
      circuitId: 'submitThreatProof',
      contractAddress: this.contractAddress,
      coinPublicKeyOrZswapState: ZERO_COIN_PUBLIC_KEY,
      contractState: this.contractState,
      privateState: {
        adminSecret: new Uint8Array(32),
        memberSecret,
        merkleSiblings: merkleProof.siblings,
        merkleDirections: merkleProof.directions,
      },
    });

    const circuitResult = await this.contract.circuits.submitThreatProof(
      circuitCtx,
      iocHashBytes,
      BigInt(request.categoryCode)
    );

    const zkNullifier = bytesToHex(circuitResult.result);
    const merkleRoot = merkleProof.rootHex;
    const canonicalIocHash = bytesToHex(iocHashBytes);

    const transcriptDigest = computeTranscriptDigest(
      circuitResult.context.callProofDataTrace,
      {
        merkleRoot,
        canonicalIocHash,
        categoryCode: request.categoryCode,
        zkNullifier,
      }
    );

    const callTrace = circuitResult.context.callProofDataTrace;
    if (callTrace.length === 0) {
      throw new Error('Circuit execution produced no proof trace');
    }

    const lastCall = callTrace[callTrace.length - 1];
    const preimage = compactRuntime.proofDataIntoSerializedPreimage(
      lastCall.input,
      lastCall.output,
      lastCall.publicTranscript,
      lastCall.privateTranscriptOutputs
    );
    const provingProvider = httpClientProvingProvider(
      this.proofServerUrl,
      this.zkConfigProvider
    );
    const proofBytes = await provingProvider.prove(preimage, 'submitThreatProof');
    if (proofBytes.length === 0) {
      throw new Error('Midnight Proof Server returned empty proof bytes');
    }

    const payload: SerializedZkProofPayload = {
      version: 'cybershield-midnight-v1',
      provingMode: 'proof-server',
      circuitId: 'submitThreatProof',
      merkleRoot,
      canonicalIocHash,
      categoryCode: request.categoryCode,
      zkNullifier,
      transcriptDigest,
      snarkProofBase64: Buffer.from(proofBytes).toString('base64'),
    };

    return {
      zkProof: Buffer.from(JSON.stringify(payload), 'utf8').toString('base64'),
      zkNullifier,
      merkleRoot,
      provingMode: 'proof-server',
    };
  }

  /**
   * @deprecated This helper checks the legacy local proof envelope for tests.
   * It does not verify a SNARK. Live reports use confirmed Preview contract state.
   */
  async verifyThreatProof(request: VerifyThreatProofRequest): Promise<VerifyThreatProofResult> {
    let iocHashHex: string;
    let nullifierHex: string;
    let rootHex: string;

    try {
      iocHashHex = bytesToHex(hexToBytes32(request.canonicalIocHash, 'canonicalIocHash'));
      nullifierHex = bytesToHex(hexToBytes32(request.zkNullifier, 'zkNullifier'));
      rootHex = bytesToHex(hexToBytes32(request.merkleRoot, 'merkleRoot'));
    } catch (err) {
      return {
        verified: false,
        reason: err instanceof Error ? err.message : 'Invalid hex input',
      };
    }

    const activeRoot = this.getMembersRoot();
    if (rootHex !== activeRoot) {
      return {
        verified: false,
        reason: `Stale or invalid merkleRoot (expected ${activeRoot}, got ${rootHex})`,
      };
    }

    let parsed: SerializedZkProofPayload;
    try {
      const decoded = Buffer.from(request.zkProof, 'base64').toString('utf8');
      parsed = JSON.parse(decoded) as SerializedZkProofPayload;
    } catch {
      return {
        verified: false,
        reason: 'Malformed zkProof artifact',
      };
    }

    if (
      parsed.version !== 'cybershield-midnight-v1' ||
      parsed.provingMode !== 'proof-server' ||
      parsed.circuitId !== 'submitThreatProof' ||
      parsed.merkleRoot !== rootHex ||
      parsed.canonicalIocHash !== iocHashHex ||
      parsed.categoryCode !== request.categoryCode ||
      parsed.zkNullifier !== nullifierHex ||
      !/^[a-f0-9]{64}$/.test(parsed.transcriptDigest) ||
      typeof parsed.snarkProofBase64 !== 'string'
    ) {
      return {
        verified: false,
        reason: 'zkProof public inputs mismatch or invalid proof structure',
      };
    }

    const expectedDigest = computeTranscriptDigest(
      [
        {
          circuitId: 'submitThreatProof',
          contractAddress: this.contractAddress,
        } as compactRuntime.CallProofData,
      ],
      {
        merkleRoot: rootHex,
        canonicalIocHash: iocHashHex,
        categoryCode: request.categoryCode,
        zkNullifier: nullifierHex,
      }
    );
    if (parsed.transcriptDigest !== expectedDigest) {
      return {
        verified: false,
        reason: 'zkProof transcriptDigest mismatch for contract or public inputs',
      };
    }

    const rawProofBytes = new Uint8Array(Buffer.from(parsed.snarkProofBase64, 'base64'));
    if (rawProofBytes.length === 0) {
      return {
        verified: false,
        reason: 'Empty SNARK proof bytes',
      };
    }

    try {
      Proof.deserialize(rawProofBytes);
    } catch {
      return {
        verified: false,
        reason: 'Invalid Midnight SNARK proof bytes (Proof.deserialize failed)',
      };
    }

    if (this.spentNullifiers.has(nullifierHex)) {
      return {
        verified: false,
        reason: 'Duplicate submission: zkNullifier already used for this IOC',
      };
    }

    this.spentNullifiers.add(nullifierHex);
    return { verified: true };
  }

  /** Build a record conforming to `schemas/submission.schema.json`. */
  toSubmissionRecord(params: {
    submissionId?: string;
    iocHash: string;
    proofResult: ThreatProofResult;
    verification: VerifyThreatProofResult;
    submittedAt?: string;
  }): SubmissionRecord {
    const record: SubmissionRecord = {
      submissionId: params.submissionId ?? randomUUID(),
      iocHash: params.iocHash,
      zkProof: params.proofResult.zkProof,
      zkNullifier: params.proofResult.zkNullifier,
      merkleRoot: params.proofResult.merkleRoot,
      verified: params.verification.verified,
      status: params.verification.verified ? 'PRIVACY_VERIFIED' : 'REJECTED',
      submittedAt: params.submittedAt ?? new Date().toISOString(),
    };

    if (!params.verification.verified && params.verification.reason) {
      record.failureReason = params.verification.reason;
    }

    return record;
  }
}
