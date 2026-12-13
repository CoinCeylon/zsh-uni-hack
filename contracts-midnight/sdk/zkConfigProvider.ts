import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ZKConfigProvider,
  type ProverKey,
  type VerifierKey,
  type ZKIR,
} from '@midnightntwrk/midnight-js-types';

export type CyberShieldCircuitId = 'submitThreatProof' | 'submitReport' | 'updateMembersRoot';

const HERE = dirname(fileURLToPath(import.meta.url));
const CANDIDATE_FROM_SRC = resolve(HERE, '../managed/cybershield');
const CANDIDATE_FROM_DIST = resolve(HERE, '../../managed/cybershield');
export const DEFAULT_MANAGED_DIR = existsSync(resolve(CANDIDATE_FROM_SRC, 'zkir'))
  ? CANDIDATE_FROM_SRC
  : CANDIDATE_FROM_DIST;

/**
 * Loads compiled Compact ZKIR, prover keys, and verifier keys from
 * `contracts-midnight/managed/cybershield/` for the Midnight Proof Server.
 */
export class FileSystemZkConfigProvider extends ZKConfigProvider<CyberShieldCircuitId> {
  private readonly managedDir: string;

  constructor(managedDir: string = DEFAULT_MANAGED_DIR) {
    super();
    this.managedDir = managedDir;
  }

  async getZKIR(circuitId: CyberShieldCircuitId): Promise<ZKIR> {
    const bytes = await readFile(resolve(this.managedDir, 'zkir', `${circuitId}.bzkir`));
    return new Uint8Array(bytes) as ZKIR;
  }

  async getProverKey(circuitId: CyberShieldCircuitId): Promise<ProverKey> {
    const bytes = await readFile(resolve(this.managedDir, 'keys', `${circuitId}.prover`));
    return new Uint8Array(bytes) as ProverKey;
  }

  async getVerifierKey(circuitId: CyberShieldCircuitId): Promise<VerifierKey> {
    const bytes = await readFile(resolve(this.managedDir, 'keys', `${circuitId}.verifier`));
    return new Uint8Array(bytes) as VerifierKey;
  }

  override async getArtifactRuntimeVersion(): Promise<string> {
    const raw = await readFile(
      resolve(this.managedDir, 'compiler', 'contract-info.json'),
      'utf8'
    );
    const parsed = JSON.parse(raw) as {
      'compactc-version'?: string;
      'runtime-version'?: string;
    };
    if (!parsed['runtime-version']) {
      throw new Error('Missing runtime-version in compiler/contract-info.json');
    }
    return parsed['runtime-version'];
  }
}
