import { CardanoError } from './errors.js';
import type { AnchorStatus } from './anchor.js';

interface EvidenceParams {
  readonly asset: string;
  readonly address: string;
  readonly matchesDatum: (datum: string) => boolean;
}
function fail(): never { throw new CardanoError('INTEGRITY', 'Cardano anchor integrity verification failed'); }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail();
  return value as Record<string, unknown>;
}
function array(value: unknown): unknown[] { return Array.isArray(value) ? value : fail(); }
function amount(value: unknown, unit: string): bigint {
  const matches = array(object(value).amount).map(object).filter(entry => entry.unit === unit);
  if (matches.length > 1) return fail();
  if (!matches.length) return 0n;
  const quantity = matches[0]?.quantity;
  if (typeof quantity !== 'string' || !/^\d+$/.test(quantity)) return fail();
  return BigInt(quantity);
}
/** Verify original issuance, not merely possession of a transferable marker asset. */
export function inspectAnchorEvidence(tx: unknown, utxos: unknown, expected: EvidenceParams): AnchorStatus {
  const transaction = object(tx), evidence = object(utxos);
  if (transaction.valid_contract !== true || typeof transaction.block_time !== 'number' ||
      !Number.isSafeInteger(transaction.block_time) || transaction.block_time <= 0) return fail();
  const inputs = array(evidence.inputs).map(object).filter(input => input.reference !== true && input.collateral !== true);
  const outputs = array(evidence.outputs).map(object).filter(output => output.collateral !== true);
  if (inputs.some(input => amount(input, expected.asset) !== 0n)) return fail();
  const carrying = outputs.filter(output => amount(output, expected.asset) !== 0n);
  const output = carrying[0];
  if (carrying.length !== 1 || !output || amount(output, expected.asset) !== 1n ||
      output.address !== expected.address || typeof output.inline_datum !== 'string' ||
      !expected.matchesDatum(output.inline_datum)) return fail();
  const date = new Date(transaction.block_time * 1000);
  if (!Number.isFinite(date.getTime())) return fail();
  return { status: 'confirmed', anchoredAt: date.toISOString() };
}
