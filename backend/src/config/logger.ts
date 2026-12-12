import pino from 'pino';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  redact: {
    paths: [
      'req.headers.cookie',
      'req.headers.authorization',
      '*.proof',
      '*.zkProof',
      '*.trackingToken',
      '*.salt',
      '*.signedCbor',
      '*.signed_cbor',
      '*.mnemonic',
      '*.password',
      '*.seed',
      '*.memberSecretHex',
      '*.adminSecretHex',
    ],
    censor: '[REDACTED]',
  },
});

export function logAnonymousIntake(event: {
  readonly submissionId: string;
  readonly stage: string;
  readonly timeWindow: string;
  readonly detail?: string;
}): void {
  // Never attach IP, User-Agent, cookies, contributor identity, or raw proofs.
  logger.info(
    {
      scope: 'anonymous-intake',
      submissionId: event.submissionId,
      stage: event.stage,
      timeWindow: event.timeWindow,
      ...(event.detail ? { detail: event.detail } : {}),
    },
    'Submission lifecycle transition'
  );
}
