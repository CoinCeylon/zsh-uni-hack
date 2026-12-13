import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';

const maxSetupBytes = 4096;
const port = z.coerce.number().int().min(1024).max(65535);
const settingsSchema = z.strictObject({
  origin: z.string().transform(validateOrigin).optional(),
  memberPort: port.default(6301),
  proofPort: port.default(6300),
  idleMs: z.coerce.number().int().min(1000).max(3_600_000).default(120_000),
  dockerExecutable: z.string().min(1).optional(),
});
const handoff = z.strictObject({ version: z.literal(1), origin: z.string().transform(validateOrigin) });

export function validateOrigin(input) {
  const url = URL.parse(input);
  const local = url?.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url?.origin !== input || !(url.protocol === 'https:' || local)) {
    throw new Error('Use the exact HTTPS CyberShield origin, or a local HTTP development origin.');
  }
  return url.origin;
}

export function parseSetupFile(contents) {
  if (Buffer.byteLength(contents) > maxSetupBytes) throw new Error('The site setup file is too large.');
  return handoff.parse(JSON.parse(contents));
}

export const windowsSetupProtocol = 'cybershield-companion';

export function setupOriginFromArgs(args) {
  const prefix = `${windowsSetupProtocol}://setup?`;
  const link = args.find((arg) => arg.startsWith(prefix));
  if (!link || Buffer.byteLength(link) > maxSetupBytes || link.includes('#')) return undefined;
  const params = new URLSearchParams(link.slice(prefix.length));
  if (params.size !== 1 || !params.has('origin')) return undefined;
  try {
    return validateOrigin(params.get('origin'));
  } catch {
    return undefined;
  }
}

export async function loadSettings(path, env = process.env) {
  let saved = {};
  try {
    saved = JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const entries = {
    origin: env.CYBERSHIELD_ORIGIN,
    memberPort: env.CYBERSHIELD_MEMBER_PORT,
    proofPort: env.CYBERSHIELD_PROOF_PORT,
    idleMs: env.CYBERSHIELD_PROOF_IDLE_MS,
    dockerExecutable: env.CYBERSHIELD_DOCKER_EXECUTABLE,
  };
  const config = settingsSchema.parse({
    ...saved, ...Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== undefined)),
  });
  if (config.memberPort === config.proofPort) throw new Error('The companion and proof server require distinct ports.');
  return { config, saved };
}

export async function saveOrigin(path, saved, origin) {
  const next = { ...saved, origin: validateOrigin(origin) };
  const staged = `${path}.${randomUUID()}.tmp`;
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(staged, JSON.stringify(next, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  try {
    await rename(staged, path);
  } catch (error) {
    await unlink(staged);
    throw error;
  }
  return next;
}
