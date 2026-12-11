import { createHash } from 'node:crypto';
import type { Campaign, Indicator, Receipt, Warning } from '../lib/contracts';

export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const timeWindow = (time: number) => new Date(Math.floor(time / 3_600_000) * 3_600_000).toISOString();
const base = Date.now();
const hoursAgo = (hours: number) => timeWindow(base - hours * 3_600_000);

const receipts: Receipt[] = [
  { id: 'rc-201', txHash: hash('fixture-cardano'), commitment: hash('fixture-commitment'), timeWindow: hoursAgo(3), demo: true },
];
const indicators: Indicator[] = [
  { type: 'domain', value: 'secure-auth[.]example', category: 'phishing', detectedAt: hoursAgo(6), hash: hash('demo-a'), campaignId: 'cmp-24', corroboration: 3, confidence: 'validated' },
  { type: 'domain', value: 'portal-verify[.]example', category: 'phishing', detectedAt: hoursAgo(4), hash: hash('demo-b'), campaignId: 'cmp-24', corroboration: 2, confidence: 'corroborated' },
  { type: 'ip', value: '203.0.113[.]18', category: 'phishing', detectedAt: hoursAgo(3), hash: hash('demo-c'), campaignId: 'cmp-24', corroboration: 2, confidence: 'corroborated' },
  { type: 'ip', value: '198.51.100[.]42', category: 'c2', detectedAt: hoursAgo(10), hash: hash('demo-d'), campaignId: 'cmp-19', corroboration: 2, confidence: 'corroborated' },
];
const campaigns: Campaign[] = [
  {
    id: 'cmp-24', name: 'Credential harvesting cluster', category: 'phishing',
    summary: 'Multiple lookalike sign-in domains use shared public infrastructure. Independent observations support investigating the indicators as one campaign.',
    confidence: 'validated', score: 0.92, firstSeen: hoursAgo(42), lastSeen: hoursAgo(3), sector: 'Healthcare',
    indicators: indicators.slice(0, 3),
    evidence: [
      { id: 'ev-1', relation: 'Shared IP', summary: 'Both lookalike domains resolved to the same public infrastructure within the observed window.', weight: 0.9 },
      { id: 'ev-2', relation: 'Similar domain', summary: 'Independent observations show repeated identity-verification wording across the domains.', weight: 0.74 },
    ],
    graph: {
      nodes: [
        { id: 'a', label: indicators[0].value, type: 'Domain' }, { id: 'b', label: indicators[1].value, type: 'Domain' },
        { id: 'c', label: indicators[2].value, type: 'IP address' },
      ],
      edges: [{ id: 'ab', source: 'a', target: 'b', evidenceId: 'ev-2' }, { id: 'ac', source: 'a', target: 'c', evidenceId: 'ev-1' }, { id: 'bc', source: 'b', target: 'c', evidenceId: 'ev-1' }],
    },
  },
  {
    id: 'cmp-19', name: 'Recurring beacon infrastructure', category: 'c2',
    summary: 'A public infrastructure cluster appears in more than one defensive observation.',
    confidence: 'corroborated', score: 0.71, firstSeen: hoursAgo(31), lastSeen: hoursAgo(10), sector: 'All sectors',
    indicators: [indicators[3]], evidence: [{ id: 'ev-3', relation: 'External feed match', summary: 'The public IP appears in an independent threat feed.', weight: 0.71 }],
  },
  {
    id: 'cmp-16', name: 'Email delivery abuse', category: 'malware', summary: 'A public feed reported delivery infrastructure used by a malicious email campaign.',
    confidence: 'unverified', score: 0.42, firstSeen: hoursAgo(64), lastSeen: hoursAgo(27), sector: 'Banking',
    indicators: [], evidence: [{ id: 'ev-4', relation: 'External feed signal', summary: 'The indicator awaits independent corroboration.', weight: 0.42 }],
  },
];
const warnings: Warning[] = [
  { id: 'w-1042', title: 'Coordinated credential harvesting', summary: 'Related phishing domains are imitating common sign-in portals. Review recent sign-in telemetry and proxy logs for the associated indicators.',
    sector: 'Healthcare', severity: 'critical', confidence: 'validated', issuedAt: hoursAgo(3), campaignId: 'cmp-24', proofVerified: true, receiptId: 'rc-201',
    mitigations: ['Review recent DNS and proxy telemetry for the linked indicators.', 'Enforce phishing-resistant MFA on exposed accounts.'] },
  { id: 'w-1039', title: 'Recurring command-and-control beacons', summary: 'A recurring destination appears in independent observations.',
    sector: 'All sectors', severity: 'high', confidence: 'corroborated', issuedAt: hoursAgo(10), campaignId: 'cmp-19',
    mitigations: ['Review recent egress telemetry for the reported destination.'] },
  { id: 'w-1038', title: 'Suspicious account verification traffic', summary: 'Additional lookalike infrastructure has been observed.',
    sector: 'Healthcare', severity: 'medium', confidence: 'corroborated', issuedAt: hoursAgo(18), campaignId: 'cmp-24',
    mitigations: ['Review identity-provider alerts and phishing reports.'] },
  { id: 'w-1037', title: 'Malicious email delivery infrastructure', summary: 'An external feed identified infrastructure distributing suspicious messages.',
    sector: 'Banking', severity: 'medium', confidence: 'unverified', issuedAt: hoursAgo(27), campaignId: 'cmp-16',
    mitigations: ['Review quarantined email for matching activity.'] },
];
export const fixtures = { warnings, campaigns, receipts, indicators };
