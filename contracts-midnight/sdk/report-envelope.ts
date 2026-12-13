import { createHash } from 'node:crypto';
const hex = /^[a-f0-9]{64}$/;
const base64 = /^[A-Za-z0-9+/]+={0,2}$/;

export interface PreviewReportEnvelope {
  version: 'cybershield-preview-v1';
  transaction: string;
  nullifier: string;
  salt: string;
}

export function parsePreviewReportEnvelope(proof: string): PreviewReportEnvelope | undefined {
  try {
    const value = JSON.parse(Buffer.from(proof, 'base64').toString('utf8'));
    if (value?.version !== 'cybershield-preview-v1' ||
        typeof value.transaction !== 'string' || value.transaction.length < 4 ||
        value.transaction.length > 48000 || !base64.test(value.transaction) ||
        typeof value.nullifier !== 'string' || !hex.test(value.nullifier) ||
        typeof value.salt !== 'string' || !hex.test(value.salt)) return undefined;
    return value;
  } catch {
    return undefined;
  }
}

export interface PreviewReport {
  readonly indicatorType: string;
  readonly category: string;
  readonly timestamp: string;
  readonly sector: string;
  readonly techniques: readonly string[];
}

export function computePreviewReportCommitment(report: PreviewReport, salt: string): string {
  return createHash('sha256').update('CYBERSHIELD_PREVIEW_REPORT_V1\0').update(JSON.stringify([
    salt, report.indicatorType, report.category, report.timestamp, report.sector,
    report.techniques,
  ])).digest('hex');
}
