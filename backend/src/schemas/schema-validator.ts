import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Ajv2020Module, { type ValidateFunction } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import { REPO_ROOT } from '../config/env.js';
import type {
  CampaignRecord,
  IocRecord,
  ReceiptRecord,
  SubmissionRecord,
  WarningRecord,
} from '../types/domain.js';

type AjvConstructor = new (opts?: Record<string, unknown>) => {
  compile<T>(schema: unknown): ValidateFunction<T>;
};

type AddFormatsFn = (ajv: unknown) => void;

const Ajv2020 = (
  (Ajv2020Module as unknown as { default?: AjvConstructor }).default ?? Ajv2020Module
) as unknown as AjvConstructor;
const addFormats = (
  (addFormatsModule as unknown as { default?: AddFormatsFn }).default ?? addFormatsModule
) as unknown as AddFormatsFn;

function loadSchema(filename: string): unknown {
  const fullPath = resolve(REPO_ROOT, 'schemas', filename);
  return JSON.parse(readFileSync(fullPath, 'utf8')) as unknown;
}

export class SchemaValidationError extends Error {
  constructor(
    readonly schemaName: string,
    readonly details: string
  ) {
    super(`Schema validation failed (${schemaName}): ${details}`);
    this.name = 'SchemaValidationError';
  }
}

export interface StageSchemaValidator {
  assertIoc(data: unknown): IocRecord;
  assertSubmission(data: unknown): SubmissionRecord;
  assertReceipt(data: unknown): ReceiptRecord;
  assertCampaign(data: unknown): CampaignRecord;
  assertWarning(data: unknown): WarningRecord;
}

export function createStageSchemaValidator(): StageSchemaValidator {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);

  const iocValidator = ajv.compile<IocRecord>(loadSchema('ioc.schema.json'));
  const submissionValidator = ajv.compile<SubmissionRecord>(loadSchema('submission.schema.json'));
  const receiptValidator = ajv.compile<ReceiptRecord>(loadSchema('receipt.schema.json'));
  const campaignValidator = ajv.compile<CampaignRecord>(loadSchema('campaign.schema.json'));
  const warningValidator = ajv.compile<WarningRecord>(loadSchema('warning.schema.json'));

  function assertValid<T>(name: string, validator: ValidateFunction<T>, data: unknown): T {
    if (!validator(data)) {
      const details = (validator.errors ?? [])
        .map((err) => `${err.instancePath || '/'} ${err.message ?? 'invalid'}`)
        .join('; ');
      throw new SchemaValidationError(name, details || 'unknown validation error');
    }
    return data;
  }

  return {
    assertIoc: (data) => assertValid('ioc.schema.json', iocValidator, data),
    assertSubmission: (data) => assertValid('submission.schema.json', submissionValidator, data),
    assertReceipt: (data) => assertValid('receipt.schema.json', receiptValidator, data),
    assertCampaign: (data) => assertValid('campaign.schema.json', campaignValidator, data),
    assertWarning: (data) => assertValid('warning.schema.json', warningValidator, data),
  };
}
