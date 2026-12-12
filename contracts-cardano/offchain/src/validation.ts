import { CardanoError, type CardanoErrorCode } from './errors.js';
import { THREAT_CATEGORIES, type AnchorCommitmentInput, type ThreatCategory } from './types.js';

const HEX_32 = /^[0-9a-fA-F]{64}$/;
const RFC3339 = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const HOUR_MS = 3_600_000;

export function requireRecord(value: unknown, code: CardanoErrorCode): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new CardanoError(code, 'Expected an object.');
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new CardanoError(code, 'Expected a plain object.');
  }
  return value as Record<string, unknown>;
}

export function requireKeys(
  record: Record<string, unknown>, required: readonly string[], optional: readonly string[],
  code: CardanoErrorCode,
): void {
  const allowed = new Set([...required, ...optional]);
  if (Reflect.ownKeys(record).some((key) => typeof key !== 'string' || !allowed.has(key)) ||
    required.some((key) => !Object.hasOwn(record, key))) {
    throw new CardanoError(code, 'Missing required fields or unexpected properties.');
  }
}

export function requireIdentifier(value: unknown, field: string, code: CardanoErrorCode): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new CardanoError(code, `${field} must be a non-empty string.`);
  }
  return value;
}

export function requireHex32(value: unknown, field: string, code: CardanoErrorCode): string {
  if (typeof value !== 'string' || !HEX_32.test(value)) {
    throw new CardanoError(code, `${field} must contain exactly 64 hexadecimal characters.`);
  }
  return value.toLowerCase();
}

export function requireCategory(value: unknown, code: CardanoErrorCode): ThreatCategory {
  if (typeof value !== 'string' || !(THREAT_CATEGORIES as readonly string[]).includes(value)) {
    throw new CardanoError(code, 'Invalid threat category.');
  }
  return value as ThreatCategory;
}

function validCalendarDate(year: number, month: number, day: number): boolean {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthLengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= (monthLengths[month - 1] ?? 0);
}

/** Parse a real RFC3339 calendar date with an explicit time zone; no implicit local time. */
export function parseTimestamp(value: unknown, field: string, code: CardanoErrorCode): number {
  const match = typeof value === 'string' ? RFC3339.exec(value) : null;
  if (!match) throw new CardanoError(code, `${field} must be an ISO timestamp with a time zone.`);
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
  const zone = match[7];
  const validOffset = zone === 'Z' || (Number(zone?.slice(1, 3)) < 24 && Number(zone?.slice(4, 6)) < 60);
  const milliseconds = Date.parse(value as string);
  if (!validCalendarDate(year!, month!, day!) || hour! >= 24 || minute! >= 60 || second! >= 60 ||
      !validOffset || !Number.isFinite(milliseconds)) {
    throw new CardanoError(code, `${field} is not a valid calendar timestamp.`);
  }
  return milliseconds;
}

/** UTC hour boundary, represented in milliseconds for Date interoperability. */
export function hourBucket(milliseconds: number, code: CardanoErrorCode): number {
  const bucket = Math.floor(milliseconds / HOUR_MS) * HOUR_MS;
  if (!Number.isSafeInteger(bucket) || bucket <= 0) {
    throw new CardanoError(code, 'Time window must be a positive UTC hour boundary.');
  }
  return bucket;
}

export function validateAnchorInput(value: unknown): AnchorCommitmentInput {
  const code = 'INVALID_INPUT';
  const input = requireRecord(value, code);
  requireKeys(input, ['submissionId', 'iocHash', 'category', 'zkNullifier', 'timestamp'], [], code);
  hourBucket(parseTimestamp(input.timestamp, 'timestamp', code), code);
  return {
    submissionId: requireIdentifier(input.submissionId, 'submissionId', code),
    iocHash: requireHex32(input.iocHash, 'iocHash', code),
    category: requireCategory(input.category, code),
    zkNullifier: requireHex32(input.zkNullifier, 'zkNullifier', code),
    timestamp: input.timestamp as string,
  };
}
