import { createHash } from 'node:crypto';
import * as compactRuntime from '@midnight-ntwrk/compact-runtime';
import type { MerkleProofPath } from './types.js';

export const MERKLE_DEPTH = 4;
export const MAX_CONSORTIUM_MEMBERS = 2 ** MERKLE_DEPTH; // 16

const BYTES_32 = new compactRuntime.CompactTypeBytes(32);
const VEC2_BYTES_32 = new compactRuntime.CompactTypeVector(2, BYTES_32);
const VEC3_BYTES_32 = new compactRuntime.CompactTypeVector(3, BYTES_32);

const EMPTY_LEAF = new Uint8Array(32);

/** Pad an ASCII domain tag to 32 bytes (matches Compact `pad(32, "...")`). */
export function domainTag32(tag: string): Uint8Array {
  const buf = new Uint8Array(32);
  const encoded = Buffer.from(tag, 'utf8');
  if (encoded.length > 32) {
    throw new Error(`Domain tag exceeds 32 bytes: ${tag}`);
  }
  buf.set(encoded, 0);
  return buf;
}

/** Convert a 64-char hex string into a 32-byte Uint8Array. */
export function hexToBytes32(hex: string, label = 'value'): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (!/^[a-fA-F0-9]{64}$/.test(clean)) {
    throw new Error(`Invalid 32-byte hex for ${label}: expected 64 hex characters`);
  }
  return new Uint8Array(Buffer.from(clean, 'hex'));
}

/** Convert a 32-byte Uint8Array to lowercase 64-char hex string. */
export function bytesToHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('hex');
}

/** Compute SHA-256 hex digest of an already-canonicalized IOC string. */
export function hashCanonicalIoc(canonicalIoc: string): string {
  if (!canonicalIoc || canonicalIoc.trim().length === 0) {
    throw new Error('canonicalIoc must be a non-empty string');
  }
  return createHash('sha256').update(canonicalIoc, 'utf8').digest('hex');
}

/** Compute domain-separated member leaf matching `cybershield.compact`. */
export function computeMemberLeafBytes(memberSecret: Uint8Array): Uint8Array {
  return compactRuntime.persistentHash(VEC2_BYTES_32, [
    domainTag32('CYBERSHIELD_MEMBER_V1'),
    memberSecret,
  ]);
}

/** Compute domain-separated member leaf hex from 64-char hex secret. */
export function computeMemberLeafHex(memberSecretHex: string): string {
  return bytesToHex(computeMemberLeafBytes(hexToBytes32(memberSecretHex, 'memberSecretHex')));
}

/** Compute domain-separated admin commitment matching `cybershield.compact`. */
export function computeAdminCommitmentBytes(adminSecret: Uint8Array): Uint8Array {
  return compactRuntime.persistentHash(VEC2_BYTES_32, [
    domainTag32('CYBERSHIELD_ADMIN_V1'),
    adminSecret,
  ]);
}

/** Compute domain-separated admin commitment hex from 64-char hex secret. */
export function computeAdminCommitmentHex(adminSecretHex: string): string {
  return bytesToHex(computeAdminCommitmentBytes(hexToBytes32(adminSecretHex, 'adminSecretHex')));
}

/** Compute domain-separated nullifier matching `cybershield.compact`. */
export function computeNullifierBytes(
  memberSecret: Uint8Array,
  canonicalIocHash: Uint8Array
): Uint8Array {
  return compactRuntime.persistentHash(VEC3_BYTES_32, [
    domainTag32('CYBERSHIELD_SUBMISSION_V1'),
    memberSecret,
    canonicalIocHash,
  ]);
}

/** Hash two 32-byte Merkle nodes using Compact's `persistentHash`. */
export function hashMerklePair(left: Uint8Array, right: Uint8Array): Uint8Array {
  return compactRuntime.persistentHash(VEC2_BYTES_32, [left, right]);
}

/**
 * Depth-4 consortium Merkle tree (up to 16 organizations) using Compact's
 * native `persistentHash` so roots and paths match `cybershield.compact` 1:1.
 */
export class ConsortiumMerkleTree {
  private readonly slots: (Uint8Array | null)[];

  constructor(initialLeavesHex: string[] = []) {
    if (initialLeavesHex.length > MAX_CONSORTIUM_MEMBERS) {
      throw new Error(`Consortium tree supports at most ${MAX_CONSORTIUM_MEMBERS} members`);
    }
    this.slots = new Array<Uint8Array | null>(MAX_CONSORTIUM_MEMBERS).fill(null);
    initialLeavesHex.forEach((leafHex, idx) => {
      this.slots[idx] = hexToBytes32(leafHex, `leaf[${idx}]`);
    });
  }

  /** Add a member leaf commitment if not already present. */
  addMember(leafHex: string): void {
    const target = leafHex.toLowerCase();
    if (this.hasLeaf(target)) {
      throw new Error(`Member leaf already registered: ${target}`);
    }
    const emptyIdx = this.slots.findIndex((s) => s === null);
    if (emptyIdx === -1) {
      throw new Error(`Consortium tree is full (max ${MAX_CONSORTIUM_MEMBERS} members)`);
    }
    this.slots[emptyIdx] = hexToBytes32(target, 'leafHex');
  }

  /** Revoke a member leaf commitment by clearing its slot. */
  revokeMember(leafHex: string): void {
    const idx = this.findLeafIndex(leafHex);
    if (idx === -1) {
      throw new Error(`Cannot revoke unknown member leaf: ${leafHex}`);
    }
    this.slots[idx] = null;
  }

  hasLeaf(leafHex: string): boolean {
    return this.findLeafIndex(leafHex) !== -1;
  }

  private findLeafIndex(leafHex: string): number {
    const target = hexToBytes32(leafHex, 'leafHex');
    return this.slots.findIndex(
      (slot) => slot !== null && Buffer.from(slot).equals(Buffer.from(target))
    );
  }

  /** Build all 5 tree levels (level 0 = 16 leaves, level 4 = [root]). */
  private buildLevels(): Uint8Array[][] {
    const level0 = this.slots.map((slot) => (slot ? new Uint8Array(slot) : new Uint8Array(EMPTY_LEAF)));
    const levels: Uint8Array[][] = [level0];

    let current: Uint8Array[] = level0;
    for (let depth = 0; depth < MERKLE_DEPTH; depth++) {
      const next: Uint8Array[] = [];
      for (let i = 0; i < current.length; i += 2) {
        next.push(hashMerklePair(current[i], current[i + 1]));
      }
      levels.push(next);
      current = next;
    }

    return levels;
  }

  getRootBytes(): Uint8Array {
    const levels = this.buildLevels();
    return levels[MERKLE_DEPTH][0];
  }

  getRootHex(): string {
    return bytesToHex(this.getRootBytes());
  }

  /** Compute depth-4 Merkle inclusion path for a registered leaf. */
  getMerkleProof(leafHex: string): MerkleProofPath {
    const idx = this.findLeafIndex(leafHex);
    if (idx === -1) {
      throw new Error('Member leaf is not in the active consortium tree');
    }

    const levels = this.buildLevels();
    const siblings: Uint8Array[] = [];
    const directions: boolean[] = [];

    let cursor = idx;
    for (let depth = 0; depth < MERKLE_DEPTH; depth++) {
      const isRight = cursor % 2 === 1;
      const siblingIdx = isRight ? cursor - 1 : cursor + 1;
      siblings.push(levels[depth][siblingIdx]);
      directions.push(isRight);
      cursor = Math.floor(cursor / 2);
    }

    return {
      siblings,
      directions,
      rootHex: bytesToHex(levels[MERKLE_DEPTH][0]),
    };
  }
}
