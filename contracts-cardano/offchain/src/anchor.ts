import { createHash } from 'node:crypto';
import { generateSalt, prepareCommitment } from './commitment.js';
import { CardanoError } from './errors.js';
import { buildReceipt, validateReceipt } from './receipt.js';
import { validateAnchorInput } from './validation.js';
import type { AnchoringReceipt, AnchorCommitmentInput, PreparedCommitment } from './types.js';

export interface SignedAnchor { readonly txHash: string; readonly cbor: string }
export type AnchorStatus = { readonly status: 'pending' } | { readonly status: 'confirmed'; readonly anchoredAt: string };
export interface AnchorTransport {
  build(commitment: PreparedCommitment): Promise<SignedAnchor>;
  submit(signed: SignedAnchor): Promise<void>;
  inspect(txHash: string, expected: PreparedCommitment): Promise<AnchorStatus>;
  health(): Promise<boolean>;
}
export interface AnchorRecord {
  readonly fingerprint: string;
  readonly salt: string;
  readonly commitment: PreparedCommitment;
  readonly signed: SignedAnchor;
}
/** Production implementations must persist records and serialize operations across all relayer workers. */
export interface AnchorStore {
  exclusive<T>(operation: () => Promise<T>): Promise<T>;
  get(submissionId: string): Promise<AnchorRecord | undefined>;
  save(submissionId: string, record: AnchorRecord): Promise<void>;
  pendingSubmissionId(): Promise<string | undefined>;
  markConfirmed(submissionId: string): Promise<void>;
}
/** Volatile store for tests and single-process demonstrations only. */
export class MemoryAnchorStore implements AnchorStore {
  private readonly records = new Map<string, AnchorRecord>();
  private tail: Promise<void> = Promise.resolve();
  private pendingId: string | undefined;
  async exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tail.then(operation);
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }
  async get(id: string): Promise<AnchorRecord | undefined> {
    const record = this.records.get(id);
    return record === undefined ? undefined : structuredClone(record);
  }
  async save(id: string, record: AnchorRecord): Promise<void> {
    if (this.pendingId !== undefined || this.records.has(id)) throw new CardanoError('CONFLICT', 'Anchor record already exists');
    this.records.set(id, structuredClone(record));
    this.pendingId = id;
  }
  async pendingSubmissionId(): Promise<string | undefined> { return this.pendingId; }
  async markConfirmed(id: string): Promise<void> { if (this.pendingId === id) this.pendingId = undefined; }
}
function fingerprint(input: AnchorCommitmentInput): string {
  return createHash('sha256').update(JSON.stringify([
    input.submissionId, input.iocHash, input.category, input.zkNullifier, new Date(input.timestamp).toISOString(),
  ])).digest('hex');
}
function pending(cause?: unknown): CardanoError {
  return new CardanoError('CONFIRMATION_TIMEOUT', 'Cardano transaction pending; retry the same submission ID', { retryable: true, cause });
}
function validSigned(signed: SignedAnchor): boolean {
  return /^[a-f0-9]{64}$/.test(signed.txHash) && /^(?:[a-fA-F0-9]{2})+$/.test(signed.cbor);
}
export interface CardanoClient {
  anchorCommitmentOnCardano(input: AnchorCommitmentInput): Promise<AnchoringReceipt>;
  verifyAnchoringReceipt(receipt: AnchoringReceipt): Promise<boolean>;
  getTransactionStatus(submissionId: string): Promise<AnchorStatus>;
  checkCardanoHealth(): Promise<boolean>;
}
export function createCardanoClient(transport: AnchorTransport, store: AnchorStore): CardanoClient {
  async function anchorCommitmentOnCardano(value: AnchorCommitmentInput): Promise<AnchoringReceipt> {
    const input = validateAnchorInput(value);
    const digest = fingerprint(input);
    return store.exclusive(async () => {
      let record = await store.get(input.submissionId);
      if (record && record.fingerprint !== digest) throw new CardanoError('CONFLICT', 'Submission ID conflicts with previous payload');
      if (record) {
        const expected = prepareCommitment(input, record.salt);
        if (!validSigned(record.signed) || (Object.keys(expected) as (keyof PreparedCommitment)[]).some(key => expected[key] !== record?.commitment[key]))
          throw new CardanoError('INTEGRITY', 'Stored anchor commitment is inconsistent with the original submission');
      }
      if (!record) {
        if (await store.pendingSubmissionId() !== undefined) throw pending();
        const salt = generateSalt();
        const commitment = prepareCommitment(input, salt);
        const signed = await transport.build(commitment);
        if (!validSigned(signed)) throw new CardanoError('INTEGRITY', 'Invalid signed transaction');
        record = { fingerprint: digest, salt, commitment, signed };
        await store.save(input.submissionId, record);
      }
      const before = await transport.inspect(record.signed.txHash, record.commitment);
      if (before.status === 'confirmed') {
        await store.markConfirmed(input.submissionId);
        return buildReceipt(record.commitment, record.signed.txHash, before.anchoredAt);
      }
      const active = await store.pendingSubmissionId();
      if (active !== undefined && active !== input.submissionId) throw pending();
      // The exact same signed bytes are safe to resubmit; never rebuild after an ambiguous outcome.
      try { await transport.submit(record.signed); } catch (cause) { throw pending(cause); }
      const after = await transport.inspect(record.signed.txHash, record.commitment);
      if (after.status === 'pending') throw pending();
      await store.markConfirmed(input.submissionId);
      return buildReceipt(record.commitment, record.signed.txHash, after.anchoredAt);
    });
  }
  return {
    anchorCommitmentOnCardano,
    async verifyAnchoringReceipt(value) {
      const receipt = validateReceipt(value);
      if (receipt.receiptId !== `${receipt.txHash}:${receipt.iocCommitment}`) return false;
      const expected = { submissionId: receipt.submissionId, iocCommitment: receipt.iocCommitment,
        category: receipt.category, timeWindow: receipt.timeWindow, timeWindowSeconds: Date.parse(receipt.timeWindow) / 1000,
        zkNullifier: receipt.zkNullifier };
      const inspected = await transport.inspect(receipt.txHash, expected);
      return inspected.status === 'confirmed' && Date.parse(inspected.anchoredAt) === Date.parse(receipt.anchoredAt);
    },
    async getTransactionStatus(id) {
      return store.exclusive(async () => {
        const record = await store.get(id);
        if (!record) throw new CardanoError('INVALID_INPUT', 'Unknown submission ID');
        const status = await transport.inspect(record.signed.txHash, record.commitment);
        if (status.status === 'confirmed') await store.markConfirmed(id);
        return status;
      });
    },
    checkCardanoHealth: () => transport.health(),
  };
}
