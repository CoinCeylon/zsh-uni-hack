import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT, type BackendConfig } from '../config/env.js';
import type { IntelligenceRepository } from '../db/repositories.js';
import type { MidnightVerifier } from './midnight.js';
import type { createPreviewRelay } from '../../../contracts-midnight/dist/sdk/preview-relay.js';
import type * as ReportEnvelope from '../../../contracts-midnight/dist/sdk/report-envelope.js';

export async function createMidnightPreviewVerifier(config: BackendConfig, repo: IntelligenceRepository): Promise<MidnightVerifier> {
  const address = config.midnightContractAddress;
  const adminSecretHex = config.midnightAdminSecret;
  const walletSeed = process.env.MIDNIGHT_WALLET_SEED;
  if (!address || !adminSecretHex || !walletSeed || process.env.MIDNIGHT_NETWORK !== 'preview') {
    throw new Error('Live Midnight requires a Preview contract address, admin credential, and funded Preview relay wallet.');
  }
  const sdk = resolve(REPO_ROOT, 'contracts-midnight/dist/sdk');
  const network = await import(pathToFileURL(resolve(sdk, 'preview-relay.js')).href) as {
    createPreviewRelay: typeof createPreviewRelay;
  };
  const report = await import(pathToFileURL(resolve(sdk, 'report-envelope.js')).href) as typeof ReportEnvelope;
  const persistedAddress = repo.getMidnightContractAddress();
  if (persistedAddress && persistedAddress !== address) throw new Error('Use a fresh database or migrate membership to the configured Preview contract.');
  const relay = await network.createPreviewRelay({ contractAddress: address, adminSecretHex, walletSeed,
    proofServerUrl: config.midnightProofServerUrl });
  try {
    const membership = await relay.membership();
    repo.transaction(() => {
      if (!persistedAddress) repo.saveMidnightContractAddress(address);
      if (!repo.getMidnightState()) {
        if (membership.epoch !== 0) throw new Error('Restore the membership database for this existing Midnight Preview contract.');
        repo.saveMidnightState({ merkleRoot: membership.root, memberLeaves: [], activeEpoch: membership.epoch, updatedAt: new Date().toISOString() });
      }
    });
  } catch (error) {
    await relay.close();
    throw error;
  }

  const emptyHash = '0'.repeat(64);
  return {
    async prepareMembership(leaves) {
      const previous = repo.getMidnightState();
      if (!previous) throw new Error('Midnight membership database is unavailable.');
      const root = await relay.updateMembership(leaves, previous.merkleRoot);
      return { root, activate() {} };
    },
    isDuplicateProofOrNullifier(proof) {
      const parsed = report.parsePreviewReportEnvelope(proof);
      return parsed ? repo.hasNullifier(parsed.nullifier) : false;
    },
    async verifySubmissionProof(input) {
      const parsed = report.parsePreviewReportEnvelope(input.proof);
      const failed = (reason: string) => ({
        verified: false, zkProof: input.proof, zkNullifier: parsed?.nullifier ?? emptyHash,
        merkleRoot: emptyHash, reason,
      });
      if (!parsed || !input.report) return failed('A Midnight Preview proof transaction for this report is required.');
      if (repo.hasNullifier(parsed.nullifier)) return failed('This Midnight report has already been accepted.');
      try {
        const commitment = report.computePreviewReportCommitment(input.report, parsed.salt);
        const root = await relay.confirmReport(parsed.transaction, parsed.nullifier, input.canonicalIocHash, commitment);
        if (!repo.recordNullifier(parsed.nullifier, input.canonicalIocHash, root)) return failed('This Midnight report has already been accepted.');
        return { verified: true, zkProof: input.proof, zkNullifier: parsed.nullifier, merkleRoot: root };
      } catch (error) {
        return failed(error instanceof Error && error.message === 'Midnight Preview commitment does not match this report.'
          ? error.message : 'Midnight Preview did not confirm this report.');
      }
    },
    async generateDemoProof() { throw new Error('Demo proofs are disabled for Midnight Preview.'); },
    async checkHealth() {
      try {
        const membership = await relay.membership();
        return { status: 'ok', mode: 'live', network: 'preview', contractAddress: address, merkleRoot: membership.root };
      } catch {
        return { status: 'unavailable', mode: 'live', network: 'preview', contractAddress: address };
      }
    },
    async shutdown() { await relay.close(); },
  };
}
