import { cp, mkdir } from 'node:fs/promises';

const source = new URL('../managed/cybershield/contract/', import.meta.url);
const target = new URL('../dist/managed/cybershield/contract/', import.meta.url);

await mkdir(target, { recursive: true });
await cp(source, target, { recursive: true });
