import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import type { IndicatorType } from '../types/domain.js';

const VALID_HEX_HASH_LENGTHS = new Set([32, 40, 64, 128]);

export function refangIoc(value: string): string {
  return value
    .trim()
    .replace(/^hxxps:\/\//i, 'https://')
    .replace(/^hxxp:\/\//i, 'http://')
    .replaceAll('[.]', '.')
    .replaceAll('(.)', '.')
    .replaceAll('[:]', ':');
}

function parseUrlParts(refanged: string): { host: string; path: string; query: string } {
  const candidate = refanged.includes('://') ? refanged : `http://${refanged}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(`Invalid domain or URL host: '${refanged}'`);
  }
  let host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (host.startsWith('www.') && host.length > 4) {
    host = host.slice(4);
  }
  if (!host || !host.includes('.')) {
    throw new Error(`Invalid domain or URL host: '${refanged}'`);
  }
  const path = parsed.pathname === '/' ? '' : parsed.pathname;
  const query = parsed.search.startsWith('?') ? parsed.search.slice(1) : '';
  return { host, path, query };
}

function normalizeIpv6(address: string): string {
  const parts = address.toLowerCase().split('::');
  if (parts.length > 2) {
    throw new Error(`Invalid IP address: '${address}'`);
  }
  const left = parts[0] ? parts[0].split(':').map((g) => g.padStart(4, '0')) : [];
  const right = parts[1] ? parts[1].split(':').map((g) => g.padStart(4, '0')) : [];
  const missing = 8 - (left.length + right.length);
  const full =
    parts.length === 2
      ? [...left, ...Array.from({ length: missing }, () => '0000'), ...right]
      : left;
  const groups = full.map((g) => g.replace(/^0+/, '') || '0');

  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  let curLen = 0;
  for (let i = 0; i < groups.length; i += 1) {
    if (groups[i] === '0') {
      if (curStart === -1) curStart = i;
      curLen += 1;
      if (curLen > bestLen) {
        bestStart = curStart;
        bestLen = curLen;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }
  if (bestLen < 2) {
    return groups.join(':');
  }
  const before = groups.slice(0, bestStart).join(':');
  const after = groups.slice(bestStart + bestLen).join(':');
  return `${before}::${after}`;
}

export function canonicalizeIoc(rawValue: string, iocType: IndicatorType): string {
  if (!rawValue || !rawValue.trim()) {
    throw new Error('IOC value must not be empty');
  }

  const refanged = refangIoc(rawValue);

  if (iocType === 'domain') {
    return parseUrlParts(refanged).host;
  }

  if (iocType === 'url') {
    const { host, path, query } = parseUrlParts(refanged);
    if (!path && !query) {
      return host;
    }
    const base = `${host}${path}`;
    return query ? `${base}?${query}` : base;
  }

  if (iocType === 'ip') {
    const trimmed = refanged.trim();
    const ipVersion = isIP(trimmed);
    if (ipVersion === 4) {
      return trimmed
        .split('.')
        .map((octet) => String(Number.parseInt(octet, 10)))
        .join('.');
    }
    if (ipVersion === 6) {
      return normalizeIpv6(trimmed);
    }
    throw new Error(`Invalid IP address: '${rawValue}'`);
  }

  if (iocType === 'file_hash') {
    const digest = refanged.trim().toLowerCase();
    if (!VALID_HEX_HASH_LENGTHS.has(digest.length) || !/^[0-9a-f]+$/.test(digest)) {
      throw new Error(`Invalid file hash format: '${rawValue}'`);
    }
    return digest;
  }

  if (iocType === 'asn') {
    const asn = refanged.trim().toUpperCase();
    if (!/^AS[0-9]+$/.test(asn)) {
      throw new Error(`Invalid ASN format: '${rawValue}'`);
    }
    return asn;
  }

  return refanged.trim().toLowerCase();
}

export function defangIoc(canonicalValue: string, iocType: IndicatorType): string {
  if (iocType === 'domain' || iocType === 'ip' || iocType === 'email_pattern') {
    return canonicalValue.replaceAll('.', '[.]');
  }
  if (iocType === 'url') {
    const slashIndex = canonicalValue.indexOf('/');
    if (slashIndex === -1) {
      return canonicalValue.replaceAll('.', '[.]');
    }
    const host = canonicalValue.slice(0, slashIndex);
    const rest = canonicalValue.slice(slashIndex);
    return `${host.replaceAll('.', '[.]')}${rest}`;
  }
  return canonicalValue;
}

export function computeIocHash(canonicalValue: string): string {
  return createHash('sha256').update(canonicalValue, 'utf8').digest('hex');
}

export function toHourlyTimeWindow(isoTimestamp: string | number): string {
  const ms = typeof isoTimestamp === 'number' ? isoTimestamp : Date.parse(isoTimestamp);
  if (!Number.isFinite(ms)) {
    throw new Error(`Invalid timestamp for timeWindow: ${String(isoTimestamp)}`);
  }
  return new Date(Math.floor(ms / 3_600_000) * 3_600_000).toISOString();
}
