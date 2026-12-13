import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export function hasSecureStorage(safeStorage, platform = process.platform) {
  return safeStorage.isEncryptionAvailable() &&
    (platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');
}

export function encryptedCredential(directory, safeStorage, legacy) {
  const path = join(directory, 'member-secret.enc');
  let operation = Promise.resolve();

  async function get(create) {
    let encoded;
    try {
      encoded = await readFile(path);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const previous = encoded ? undefined : legacy?.(false);
    if (!encoded && !previous && !create) return undefined;
    if (!hasSecureStorage(safeStorage)) {
      throw new Error('The OS credential store is unavailable.');
    }
    if (encoded) return safeStorage.decryptString(encoded);

    const secret = previous ?? randomBytes(32).toString('hex');
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(path, safeStorage.encryptString(secret), { mode: 0o600, flag: 'wx' });
    return secret;
  }

  return (create) => {
    const next = operation.then(() => get(create));
    operation = next.catch(() => undefined);
    return next;
  };
}
