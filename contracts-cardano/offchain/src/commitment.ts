import { createHash, randomBytes } from 'node:crypto';
import type { PreparedCommitment } from './types.js';
import { hourBucket, parseTimestamp, requireHex32, validateAnchorInput } from './validation.js';

/** A 256-bit CSPRNG salt, hex-encoded for private durable backend storage. */
export function generateSalt(): string {
  return randomBytes(32).toString('hex');
}

/** The backend must reuse the same private salt for all attempts of a submission. */
export function prepareCommitment(input: unknown, salt: string): PreparedCommitment {
  const validated = validateAnchorInput(input);
  const validatedSalt = requireHex32(salt, 'salt', 'INVALID_INPUT');
  const bucket = hourBucket(parseTimestamp(validated.timestamp, 'timestamp', 'INVALID_INPUT'), 'INVALID_INPUT');
  const iocCommitment = createHash('sha256')
    .update('CYBERSHIELD_IOC_COMMITMENT_V1\0', 'utf8')
    .update(Buffer.from(validatedSalt, 'hex'))
    .update(Buffer.from(validated.iocHash, 'hex'))
    .digest('hex');
  return {
    submissionId: validated.submissionId,
    iocCommitment,
    category: validated.category,
    timeWindow: new Date(bucket).toISOString(),
    timeWindowSeconds: bucket / 1000,
    zkNullifier: validated.zkNullifier,
  };
}
