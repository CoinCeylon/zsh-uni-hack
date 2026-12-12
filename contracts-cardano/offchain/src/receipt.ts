import { CardanoError } from './errors.js';
import type { AnchoringReceipt, PreparedCommitment } from './types.js';
import { hourBucket, parseTimestamp, requireCategory, requireHex32, requireIdentifier, requireKeys, requireRecord } from './validation.js';

const EXPLORER_BASE = 'https://preprod.cardanoscan.io/transaction/';

/** Stable receipt ID per commitment transaction, with no sensitive source data. */
export function buildReceipt(prepared: PreparedCommitment, txHash: string, anchoredAt: string): AnchoringReceipt {
  const hash = requireHex32(txHash, 'txHash', 'INVALID_RECEIPT');
  return validateReceipt({
    receiptId: `${hash}:${prepared.iocCommitment}`,
    submissionId: prepared.submissionId,
    iocCommitment: prepared.iocCommitment,
    category: prepared.category,
    timeWindow: prepared.timeWindow,
    zkNullifier: prepared.zkNullifier,
    txHash: hash,
    explorerUrl: `${EXPLORER_BASE}${hash}`,
    anchoredAt: new Date(parseTimestamp(anchoredAt, 'anchoredAt', 'INVALID_RECEIPT')).toISOString(),
  });
}

/** Checks the shared receipt schema and the stronger Preprod/hourly SDK invariants. */
export function validateReceipt(value: unknown): AnchoringReceipt {
  const code = 'INVALID_RECEIPT';
  const receipt = requireRecord(value, code);
  requireKeys(receipt, ['receiptId', 'submissionId', 'iocCommitment', 'category', 'timeWindow',
    'zkNullifier', 'txHash', 'anchoredAt'], ['explorerUrl'], code);
  const txHash = requireHex32(receipt.txHash, 'txHash', code);
  const timeMs = parseTimestamp(receipt.timeWindow, 'timeWindow', code);
  if (timeMs !== hourBucket(timeMs, code)) {
    throw new CardanoError(code, 'Time window must be aligned to a UTC hour.');
  }
  parseTimestamp(receipt.anchoredAt, 'anchoredAt', code);
  if (Object.hasOwn(receipt, 'explorerUrl') && receipt.explorerUrl !== `${EXPLORER_BASE}${txHash}`) {
    throw new CardanoError(code, 'Explorer URL must refer to this Preprod transaction.');
  }
  return {
    receiptId: requireIdentifier(receipt.receiptId, 'receiptId', code),
    submissionId: requireIdentifier(receipt.submissionId, 'submissionId', code),
    iocCommitment: requireHex32(receipt.iocCommitment, 'iocCommitment', code),
    category: requireCategory(receipt.category, code),
    timeWindow: receipt.timeWindow as string,
    zkNullifier: requireHex32(receipt.zkNullifier, 'zkNullifier', code),
    txHash,
    ...(typeof receipt.explorerUrl === 'string' ? {explorerUrl: receipt.explorerUrl} : {}),
    anchoredAt: receipt.anchoredAt as string,
  };
}
