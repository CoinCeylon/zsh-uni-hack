import { CompactTypeBytes, CompactTypeVector, persistentHash } from '@midnight-ntwrk/compact-runtime';
import { bytesToHex, domainTag32, hexToBytes32 } from './merkle.js';

const REPORT_BINDING = new CompactTypeVector(3, new CompactTypeBytes(32));

/** Must match the submission receipt stored by the Compact circuit. */
export function computeReportBindingHex(iocHash: string, reportCommitment: string): string {
  return bytesToHex(persistentHash(REPORT_BINDING, [
    domainTag32('CYBERSHIELD_REPORT_V1'),
    hexToBytes32(iocHash, 'indicator hash'),
    hexToBytes32(reportCommitment, 'report commitment'),
  ]));
}
