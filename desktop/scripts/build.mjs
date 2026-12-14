import { cp, mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { checkRuntimeVersion } from '@midnight-ntwrk/compact-runtime';
import { build } from 'esbuild';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const source = new URL('../../contracts-midnight/managed/cybershield/', import.meta.url);
const contractInfo = JSON.parse(await readFile(new URL('compiler/contract-info.json', source), 'utf8'));
checkRuntimeVersion(contractInfo['runtime-version']);

await build({
  absWorkingDir: cwd,
  entryPoints: ['src/main.mjs'],
  outfile: 'dist/main.js',
  platform: 'node',
  format: 'esm',
  target: 'node22',
  bundle: true,
  packages: 'external',
});

for (const asset of ['setup.html', 'setup.css', 'setup-renderer.js', 'setup-preload.cjs']) {
  await cp(new URL(`../src/${asset}`, import.meta.url), new URL(`../dist/${asset}`, import.meta.url));
}
await cp(new URL('../../frontend/public/cybersecurity-logo.svg', import.meta.url), new URL('../dist/cybersecurity-logo.svg', import.meta.url));

const managed = new URL('../managed/cybershield/', import.meta.url);
await mkdir(managed, { recursive: true });
for (const path of ['keys', 'zkir', 'compiler']) {
  await cp(new URL(path, source), new URL(path, managed), { recursive: true });
}
