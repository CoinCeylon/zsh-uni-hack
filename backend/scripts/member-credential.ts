import { randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

const hex = z.string().regex(/^[a-f0-9]{64}$/i).transform((value) => value.toLowerCase());

export function fileCredential(credentialDirectory: string) {
  const credentialPath = join(credentialDirectory, 'member-secret');

  return (create: boolean): string | undefined => {
    if (create) {
      mkdirSync(credentialDirectory, { recursive: true, mode: 0o700 });
      const directory = lstatSync(credentialDirectory);
      if (!directory.isDirectory() || (directory.mode & 0o077) !== 0) {
        throw new Error('The member credential directory must be private.');
      }
      try {
        writeFileSync(credentialPath, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
    try {
      const file = lstatSync(credentialPath);
      if (!file.isFile() || (file.mode & 0o077) !== 0) {
        throw new Error('The member credential must be a private file.');
      }
      return hex.parse(readFileSync(credentialPath, 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  };
}
