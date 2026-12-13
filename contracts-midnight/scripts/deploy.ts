import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deployContract } from '@midnightntwrk/midnight-js-contracts';
import { httpClientProofProvider } from '@midnightntwrk/midnight-js-http-client-proof-provider';
import { levelPrivateStateProvider } from '@midnightntwrk/midnight-js-level-private-state-provider';
import { validatePassword } from '@midnightntwrk/midnight-js-utils';
import { CompiledContract } from '@midnightntwrk/compact-js';
import {
  ConsortiumMerkleTree,
  FileSystemZkConfigProvider,
  computeAdminCommitmentBytes,
  hexToBytes32,
} from '../sdk/index.js';
import { createNetworkWallet, resolveEndpoints } from '../sdk/network-wallet.js';
import { Contract } from '../managed/cybershield/contract/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = existsSync(resolve(HERE, '../../package.json'))
  ? resolve(HERE, '../../..')
  : resolve(HERE, '../..');
const MANAGED_CONTRACT_DIR = resolve(REPO_ROOT, 'contracts-midnight/managed/cybershield');

async function main(): Promise<void> {
  const rawNetwork = process.env.MIDNIGHT_NETWORK ?? 'preview';
  const endpoints = resolveEndpoints(rawNetwork);
  const proofServerUrl = process.env.MIDNIGHT_PROOF_SERVER_URL ?? 'http://localhost:6300';
  const walletSeed = process.env.MIDNIGHT_WALLET_SEED;
  const adminSecretHex = process.env.MIDNIGHT_ADMIN_SECRET;
  const privateStatePassword = process.env.MIDNIGHT_PRIVATE_STATE_PASSWORD;
  if (!adminSecretHex || !/^[a-fA-F0-9]{64}$/.test(adminSecretHex) || /^(..)(?:\1){31}$/.test(adminSecretHex)) {
    throw new Error('Configure a private, randomly generated 32-byte Midnight admin secret.');
  }
  if (!privateStatePassword) throw new Error('Configure a Midnight private-state password.');

  // Fail fast if private-state encryption password violates Midnight policy
  validatePassword(privateStatePassword);

  if (!walletSeed || walletSeed === 'your_midnight_seed_here') {
    console.error(
      '[ERROR] MIDNIGHT_WALLET_SEED is not configured in .env. Follow wallets/README.md to set your 24-word Midnight seed.'
    );
    process.exit(1);
  }

  // 1. Check local Proof Server health
  const healthRes = await fetch(`${proofServerUrl.replace(/\/$/, '')}/health`, {
    signal: AbortSignal.timeout(3000),
  }).catch(() => null);
  if (!healthRes || !healthRes.ok) {
    console.error(`[ERROR] Midnight Proof Server is not reachable at ${proofServerUrl}`);
    process.exit(1);
  }
  console.log(`[OK] Proof Server reachable at ${proofServerUrl}`);

  const networkWallet = await createNetworkWallet(walletSeed, endpoints, proofServerUrl);
  try {
    // 4. Build genesis consortium Merkle tree
    const adminCommitment = computeAdminCommitmentBytes(
      hexToBytes32(adminSecretHex, 'adminSecretHex')
    );
    const tree = new ConsortiumMerkleTree();

    // 5. Configure Midnight Providers & deploy contract
    const zkConfigProvider = new FileSystemZkConfigProvider(MANAGED_CONTRACT_DIR);
    const emptyPrivateState = {
      adminSecret: hexToBytes32(adminSecretHex, 'adminSecretHex'),
      memberSecret: new Uint8Array(32),
      merkleSiblings: [
        new Uint8Array(32),
        new Uint8Array(32),
        new Uint8Array(32),
        new Uint8Array(32),
      ],
      merkleDirections: [false, false, false, false],
    };
    const witnesses = {
      localAdminSecret: (ctx: { privateState: typeof emptyPrivateState }) => [
        ctx.privateState,
        ctx.privateState.adminSecret,
      ],
      localMemberSecret: (ctx: { privateState: typeof emptyPrivateState }) => [
        ctx.privateState,
        ctx.privateState.memberSecret,
      ],
      localMerkleSiblings: (ctx: { privateState: typeof emptyPrivateState }) => [
        ctx.privateState,
        ctx.privateState.merkleSiblings,
      ],
      localMerkleDirections: (ctx: { privateState: typeof emptyPrivateState }) => [
        ctx.privateState,
        ctx.privateState.merkleDirections,
      ],
    };
    const compiledContract = CompiledContract.make('cybershield', Contract as never).pipe(
      CompiledContract.withWitnesses(witnesses as never),
      CompiledContract.withCompiledFileAssets(MANAGED_CONTRACT_DIR)
    );

    const providers = {
      config: {
        networkId: endpoints.networkId,
        ttlSeconds: 300,
      },
      privateStateProvider: levelPrivateStateProvider({
        privateStateStoreName: 'cybershield-private-state',
        privateStoragePasswordProvider: () => privateStatePassword,
        accountId: networkWallet.provider.getCoinPublicKey(),
      }),
      publicDataProvider: networkWallet.publicData,
      zkConfigProvider: zkConfigProvider as never,
      proofProvider: httpClientProofProvider({
        url: proofServerUrl,
        zkConfigProvider: zkConfigProvider as never,
      }),
      walletProvider: networkWallet.provider as never,
      midnightProvider: networkWallet.provider as never,
    };

    console.log('[INFO] Deploying cybershield.compact to Midnight...');
    const deployed = await deployContract(providers as never, {
      compiledContract: compiledContract as never,
      privateStateId: 'cybershield-private-state',
      initialPrivateState: emptyPrivateState,
      args: [adminCommitment, tree.getRootBytes()],
    } as never);

    console.log('[SUCCESS] Deployed CyberShield contract!');
    console.log(`MIDNIGHT_CONTRACT_ADDRESS=${deployed.deployTxData.public.contractAddress}`);
  } finally {
    await networkWallet.close();
  }
}

main().catch((err) => {
  console.error('Deployment failed:', err);
  process.exit(1);
});
