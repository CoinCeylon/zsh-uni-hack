import { CardanoError } from './errors.js';
import type { CommitmentDatum } from './types.js';
import { requireCategory, requireHex32 } from './validation.js';

/** Lucid serializes these fields as Constr(0, fields) in Aiken declaration order. */
export type DatumFields = [string, string, bigint, string];

export function datumFields(datum: CommitmentDatum): DatumFields {
  const code = 'INVALID_DATUM';
  if (!Number.isSafeInteger(datum.timeWindowSeconds)) {
    throw new CardanoError(code, 'Invalid on-chain UTC time window.');
  }
  const fields: DatumFields = [requireHex32(datum.iocCommitment, 'iocCommitment', code),
    Buffer.from(requireCategory(datum.category, code), 'utf8').toString('hex'),
    BigInt(datum.timeWindowSeconds), requireHex32(datum.zkNullifier, 'zkNullifier', code)];
  decodeDatumFields(fields);
  return fields;
}

/** Validates untrusted on-chain data after constructor tag zero has been checked. */
export function decodeDatumFields(fields: unknown): CommitmentDatum {
  const code = 'INVALID_DATUM';
  if (!Array.isArray(fields) || fields.length !== 4) {
    throw new CardanoError(code, 'Expected exactly four commitment datum fields.');
  }
  const [commitment, categoryHex, seconds, nullifier] = fields as readonly unknown[];
  if (typeof categoryHex !== 'string' || !/^(?:[0-9a-fA-F]{2})+$/.test(categoryHex) || categoryHex.length > 38) {
    throw new CardanoError(code, 'Invalid encoded category.');
  }
  if (typeof seconds !== 'bigint' || seconds <= 0n || seconds % 3600n !== 0n || seconds > 8_640_000_000_000n) {
    throw new CardanoError(code, 'Invalid on-chain UTC time window.');
  }
  return {
    iocCommitment: requireHex32(commitment, 'iocCommitment', code),
    category: requireCategory(Buffer.from(categoryHex, 'hex').toString('utf8'), code),
    timeWindowSeconds: Number(seconds),
    zkNullifier: requireHex32(nullifier, 'zkNullifier', code),
  };
}
