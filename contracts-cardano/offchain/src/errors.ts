export type CardanoErrorCode =
  | 'INVALID_INPUT' | 'INVALID_RECEIPT' | 'INVALID_DATUM' | 'CONFIGURATION'
  | 'PROVIDER' | 'TRANSACTION' | 'CONFIRMATION_TIMEOUT' | 'CONFLICT' | 'INTEGRITY';

interface CardanoErrorOptions {
  readonly retryable?: boolean;
  readonly cause?: unknown;
}

/** Safe public message plus a machine-readable error classification. */
export class CardanoError extends Error {
  readonly code: CardanoErrorCode;
  readonly retryable: boolean;

  constructor(code: CardanoErrorCode, message: string, options: CardanoErrorOptions = {}) {
    super(message, {cause: options.cause});
    this.name = 'CardanoError';
    this.code = code;
    this.retryable = options.retryable ?? false;
  }
}
