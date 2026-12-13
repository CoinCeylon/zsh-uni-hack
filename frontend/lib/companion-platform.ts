export const companionPlatforms = {
  'linux-x64': 'Linux (x86-64)',
  'windows-x64': 'Windows (x64)',
  'macos-arm64': 'macOS (Apple silicon)',
  'macos-x64': 'macOS (Intel)',
} as const;

export type CompanionPlatform = keyof typeof companionPlatforms;
export type CompanionDownloads = Partial<Record<CompanionPlatform, string>>;

export function isCompanionPlatform(value: string): value is CompanionPlatform {
  return Object.hasOwn(companionPlatforms, value);
}

function isSupportedSetupOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return url.origin === origin && (url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)));
  } catch {
    return false;
  }
}

export function companionWindowsSetupHref(origin: string): string | undefined {
  if (!isSupportedSetupOrigin(origin)) return undefined;
  return 'cybershield-companion://setup?origin=' + encodeURIComponent(origin);
}

export function companionSiteSetupHref(origin: string): string | undefined {
  if (!isSupportedSetupOrigin(origin)) return undefined;
  return 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify({ version: 1, origin }));
}

export function detectCompanionPlatform(userAgent: string): CompanionPlatform | null {
  if (/Android|iPhone|iPad|iPod|Mobile|CrOS/i.test(userAgent)) return null;
  if (/Windows/i.test(userAgent) && /Win64|x64|x86_64/i.test(userAgent) && !/arm64|aarch64/i.test(userAgent)) {
    return 'windows-x64';
  }
  if (/Linux/i.test(userAgent) && /x86_64|amd64/i.test(userAgent)) return 'linux-x64';
  if (/Macintosh/i.test(userAgent) && /Apple Silicon|arm64/i.test(userAgent)) return 'macos-arm64';
  return null;
}
