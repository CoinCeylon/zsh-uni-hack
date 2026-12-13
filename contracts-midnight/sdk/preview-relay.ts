import { setTimeout as delay } from 'node:timers/promises';
import { ContractCall, Transaction } from '@midnightntwrk/midnight-js-protocol/v9';
import { LedgerTransaction } from '@midnightntwrk/midnight-js-types';
import { bytesToHex, computeAdminCommitmentHex, ConsortiumMerkleTree, hexToBytes32 } from './merkle.js';
import { createNetworkWallet, resolveEndpoints } from './network-wallet.js';
import { provePreviewMembershipUpdate, readPreviewLedger } from './preview.js';
import { computeReportBindingHex } from './report-commitment.js';

export async function createPreviewRelay(config: {
  contractAddress: string;
  walletSeed: string;
  adminSecretHex: string;
  proofServerUrl: string;
}) {
  const address = config.contractAddress;
  const initial = await readPreviewLedger(address);
  if (bytesToHex(initial.admin) !== computeAdminCommitmentHex(config.adminSecretHex)) {
    throw new Error('The Midnight Preview contract administrator does not match the configured credential.');
  }
  // Decode the new ledger field before starting the sponsor wallet.
  initial.reportBindings.size();
  const wallet = await createNetworkWallet(config.walletSeed, resolveEndpoints('preview'), config.proofServerUrl);
  let queue: Promise<unknown> = Promise.resolve();

  function exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const result = queue.then(operation);
    queue = result.catch(() => {});
    return result;
  }

  async function submit(serialized: string, circuit: 'submitReport' | 'updateMembersRoot') {
    const handle = LedgerTransaction.fromBytes('v9', 'Unbound', Buffer.from(serialized, 'base64'));
    const payload = handle.deserialize({ v9: Transaction });
    const intents = [...(payload.intents?.values() ?? [])];
    const call = intents[0]?.actions[0];
    const entry = call instanceof ContractCall && (typeof call.entryPoint === 'string'
      ? call.entryPoint : Buffer.from(call.entryPoint).toString('utf8'));
    if (intents.length !== 1 || intents[0].actions.length !== 1 ||
        !(call instanceof ContractCall) || call.address !== address || entry !== circuit ||
        payload.guaranteedOffer || payload.fallibleOffer?.size || intents[0].dustActions) {
      throw new Error('Only a single CyberShield contract call can use this Preview relay.');
    }
    const balanced = await wallet.provider.balanceTx(handle);
    return wallet.provider.submitTx(balanced);
  }

  async function waitFor<T>(check: () => Promise<T | undefined>): Promise<T> {
    for (let attempt = 0; attempt < 35; attempt++) {
      const value = await check();
      if (value !== undefined) return value;
      await delay(2000);
    }
    throw new Error('Timed out waiting for Midnight Preview confirmation.');
  }

  return {
    async membership() {
      const state = await readPreviewLedger(address);
      return { root: bytesToHex(state.membersRoot), epoch: Number(state.activeEpoch) };
    },
    updateMembership(leaves: string[], previousRoot: string) {
      return exclusive(async () => {
        const nextRoot = new ConsortiumMerkleTree(leaves).getRootHex();
        const checkRoot = async () => {
          const state = await readPreviewLedger(address);
          return bytesToHex(state.membersRoot) === nextRoot ? nextRoot : undefined;
        };
        if (await checkRoot()) return nextRoot;
        const wire = await provePreviewMembershipUpdate({
          ...config, adminSecretHex: config.adminSecretHex, previousRoot, nextRoot,
        });
        await submit(wire, 'updateMembersRoot');
        return waitFor(checkRoot);
      });
    },
    confirmReport(wire: string, nullifier: string, iocHash: string, commitment: string) {
      return exclusive(async () => {
        const expected = computeReportBindingHex(iocHash, commitment);
        const key = hexToBytes32(nullifier);
        const checkReport = async () => {
          const state = await readPreviewLedger(address);
          if (!state.reportBindings.member(key)) return undefined;
          if (bytesToHex(state.reportBindings.lookup(key)) !== expected) {
            throw new Error('Midnight Preview commitment does not match this report.');
          }
          return bytesToHex(state.membersRoot);
        };
        const existing = await checkReport();
        if (existing) return existing;
        await submit(wire, 'submitReport');
        return waitFor(checkReport);
      });
    },
    async close() { await queue; await wallet.close(); },
  };
}
