import type { ThreatCategory } from '../types/domain.js';

export const CATEGORY_TO_CODE: Record<ThreatCategory, number> = {
  phishing: 1,
  malware: 2,
  c2: 3,
  ransomware: 4,
  credential_stuffing: 5,
  ddos: 6,
  other: 7,
};
