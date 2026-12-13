import { open, stat } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { isCompanionPlatform, type CompanionDownloads, type CompanionPlatform } from '../../../lib/companion-platform';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const productName = 'CyberShield Companion';
const version = '0.2.0';
const filenames: Record<CompanionPlatform, string> = {
  'linux-x64': `${productName}-${version}.AppImage`,
  'windows-x64': `${productName} Setup ${version}.exe`,
  'macos-arm64': `${productName}-${version}-arm64.dmg`,
  'macos-x64': `${productName}-${version}-x64.dmg`,
};
const releaseVariables: Record<CompanionPlatform, string> = {
  'linux-x64': 'COMPANION_LINUX_X64_URL',
  'windows-x64': 'COMPANION_WINDOWS_X64_URL',
  'macos-arm64': 'COMPANION_MACOS_ARM64_URL',
  'macos-x64': 'COMPANION_MACOS_X64_URL',
};

function releaseUrl(platform: CompanionPlatform): URL | undefined {
  const value = process.env[releaseVariables[platform]]?.trim();
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url;
  } catch {
    return undefined;
  }
}

function localInstaller(platform: CompanionPlatform): string | undefined {
  const appImage = platform === 'linux-x64' && process.env.COMPANION_LINUX_APPIMAGE?.trim();
  if (appImage) return isAbsolute(appImage) && appImage.endsWith('.AppImage') ? appImage : undefined;

  const directory = process.env.COMPANION_RELEASE_DIR?.trim();
  if (directory && !isAbsolute(directory)) return undefined;
  return resolve(directory || resolve(process.cwd(), '..', 'desktop', 'release'), filenames[platform]);
}

async function hasInstaller(platform: CompanionPlatform): Promise<boolean> {
  if (releaseUrl(platform)) return true;
  const path = localInstaller(platform);
  return path ? stat(path).then((file) => file.isFile() && file.size > 0, () => false) : false;
}

async function availableDownloads(): Promise<CompanionDownloads> {
  const links: CompanionDownloads = {};
  const platforms = Object.keys(filenames).filter(isCompanionPlatform);
  const available = await Promise.all(platforms.map(async (platform) => (await hasInstaller(platform)) ? platform : null));
  for (const platform of available) {
    if (platform) links[platform] = '/api/companion?download=' + platform;
  }
  return links;
}

async function download(platform: string, headOnly: boolean): Promise<Response> {
  if (!isCompanionPlatform(platform)) return new Response(null, { status: 404 });
  const location = releaseUrl(platform);
  if (location) {
    return new Response(null, { status: 302, headers: { Location: location.href, 'Cache-Control': 'no-store' } });
  }
  const path = localInstaller(platform);
  const file = path ? await open(path, 'r').catch(() => undefined) : undefined;
  if (!file) return new Response(null, { status: 404 });

  try {
    const info = await file.stat();
    if (!info.isFile() || info.size === 0) {
      await file.close();
      return new Response(null, { status: 404 });
    }
    const headers = {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${filenames[platform]}"`,
      'Content-Length': String(info.size),
      'Cache-Control': 'no-store',
    };
    if (headOnly) {
      await file.close();
      return new Response(null, { headers });
    }
    const stream = Readable.toWeb(file.createReadStream()) as ReadableStream<Uint8Array>;
    return new Response(stream, { headers });
  } catch {
    await file.close();
    return new Response(null, { status: 500 });
  }
}

export async function GET(request: Request): Promise<Response> {
  const platform = new URL(request.url).searchParams.get('download');
  if (platform !== null) return download(platform, false);
  return Response.json({ downloads: await availableDownloads(), linuxFilename: filenames['linux-x64'] }, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function HEAD(request: Request): Promise<Response> {
  const platform = new URL(request.url).searchParams.get('download');
  return platform === null ? new Response(null, { status: 405 }) : download(platform, true);
}
