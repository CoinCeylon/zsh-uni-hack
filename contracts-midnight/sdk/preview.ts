import { randomBytes } from 'node:crypto';
import { CompiledContract } from '@midnightntwrk/compact-js';
import { createUnprovenCallTxFromInitialStates } from '@midnightntwrk/midnight-js-contracts';
import { httpClientProofProvider } from '@midnightntwrk/midnight-js-http-client-proof-provider';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { ContractState } from "@midnight-ntwrk/compact-runtime";
import { ZswapSecretKeys } from '@midnightntwrk/midnight-js-protocol/v9';
import { Contract, ledger, type Witnesses } from '../managed/cybershield/contract/index.js';
import { bytesToHex, computeMemberLeafHex, ConsortiumMerkleTree, hexToBytes32 } from './merkle.js';
import type { CyberShieldPrivateState } from './types.js';
import { DEFAULT_MANAGED_DIR, FileSystemZkConfigProvider } from './zkConfigProvider.js';

const witnesses: Witnesses<CyberShieldPrivateState> = {
  localAdminSecret: ({ privateState }) => [privateState, privateState.adminSecret],
  localMemberSecret: ({ privateState }) => [privateState, privateState.memberSecret],
  localMerkleSiblings: ({ privateState }) => [privateState, privateState.merkleSiblings],
  localMerkleDirections: ({ privateState }) => [privateState, privateState.merkleDirections],
};

export const previewIndexer = () => indexerPublicDataProvider(
  'https://indexer.preview.midnight.network/api/v4/graphql',
  'wss://indexer.preview.midnight.network/api/v4/graphql/ws'
);

const compiledContract = CompiledContract.make('cybershield', Contract<CyberShieldPrivateState>).pipe(
  CompiledContract.withWitnesses(witnesses),
  CompiledContract.withCompiledFileAssets(DEFAULT_MANAGED_DIR),
);

export async function readPreviewLedger(contractAddress: string) {
  const state = await previewIndexer().queryContractState(contractAddress);
  if (state?.contractState.era !== 'v9') throw new Error('Midnight Preview contract state is unavailable.');
  return ledger(state.contractState.deserialize({ v9: ContractState }).data);
}

async function callPreview(
  contractAddress: string,
  circuitId: 'submitReport' | 'updateMembersRoot',
  args: [Uint8Array, Uint8Array] | [Uint8Array],
  privateState: CyberShieldPrivateState,
  proofServerUrl: string,
  expectedRoot?: string,
) {
  const states = await previewIndexer().queryZSwapAndContractState(contractAddress);
  if (states?.contractState.era !== 'v9') throw new Error('Midnight Preview contract state is unavailable.');
  const actual = ledger(states.contractState.deserialize({ v9: ContractState }).data);
  if (expectedRoot && bytesToHex(actual.membersRoot) !== expectedRoot) throw new Error('Membership changed on Preview.');
  // These circuits transfer no assets. The key pair is local to transaction construction.
  const keys = ZswapSecretKeys.fromSeed(randomBytes(32));
  const zkConfigProvider = new FileSystemZkConfigProvider();
  const call = await createUnprovenCallTxFromInitialStates(zkConfigProvider, {
    compiledContract,
    circuitId,
    contractAddress,
    args,
    coinPublicKey: keys.coinPublicKey,
    initialContractState: states.contractState,
    initialZswapChainState: states.zswapChainState,
    ledgerParameters: states.ledgerParameters,
    initialPrivateState: privateState,
    config: { networkId: 'preview', ttlSeconds: 300 },
  }, keys.encryptionPublicKey);
  const proved = await httpClientProofProvider({ url: proofServerUrl, zkConfigProvider })
    .proveTx(call.private.unprovenTx);
  return { transaction: Buffer.from(proved.serialize()).toString('base64'), result: call.private.result };
}

export async function provePreviewMembershipUpdate(input: {
  contractAddress: string;
  adminSecretHex: string;
  previousRoot: string;
  nextRoot: string;
  proofServerUrl: string;
}): Promise<string> {
  const { transaction } = await callPreview(input.contractAddress, 'updateMembersRoot',
    [hexToBytes32(input.nextRoot)], {
      adminSecret: hexToBytes32(input.adminSecretHex),
      memberSecret: new Uint8Array(32),
      merkleSiblings: Array.from({ length: 4 }, () => new Uint8Array(32)),
      merkleDirections: [false, false, false, false],
    }, input.proofServerUrl, input.previousRoot);
  return transaction;
}

export async function provePreviewReport(input: {
  contractAddress: string;
  memberSecretHex: string;
  leaves: string[];
  canonicalIocHash: string;
  reportCommitment: string;
  proofServerUrl: string;
}) {
  const tree = new ConsortiumMerkleTree(input.leaves);
  const membership = tree.getMerkleProof(computeMemberLeafHex(input.memberSecretHex));
  const { transaction, result } = await callPreview(input.contractAddress, 'submitReport',
    [hexToBytes32(input.canonicalIocHash), hexToBytes32(input.reportCommitment)], {
      adminSecret: new Uint8Array(32),
      memberSecret: hexToBytes32(input.memberSecretHex),
      merkleSiblings: membership.siblings,
      merkleDirections: membership.directions,
    }, input.proofServerUrl, membership.rootHex);
  if (!(result instanceof Uint8Array) || result.length !== 32) throw new Error('Preview circuit did not return a nullifier.');
  return { transaction, nullifier: bytesToHex(result) };
}
