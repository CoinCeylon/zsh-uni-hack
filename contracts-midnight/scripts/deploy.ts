import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as bip39 from '@scure/bip39';
import { LedgerParameters, Transaction, ZswapSecretKeys } from '@midnight-ntwrk/midnight-js-protocol/v9';
import { deployContract } from '@midnight-ntwrk/midnight-js-contracts';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import { levelPrivateStateProvider } from '@midnight-ntwrk/midnight-js-level-private-state-provider';
import { LedgerTransaction } from '@midnight-ntwrk/midnight-js-types';
import { validatePassword } from '@midnight-ntwrk/midnight-js-utils';
import { WalletEntrySchema, WalletFacade } from '@midnight-ntwrk/wallet-sdk-facade';
import { WalletSeeds } from '@midnight-ntwrk/wallet-sdk-hd';
import { ShieldedWallet } from '@midnight-ntwrk/wallet-sdk-shielded';
import { InMemoryTransactionHistoryStorage, WalletTransaction } from '@midnight-ntwrk/wallet-sdk-abstractions';
import {
  PublicKey,
  UnshieldedWallet,
  createKeystore,
} from '@midnight-ntwrk/wallet-sdk-unshielded-wallet';
import { DustWallet } from '@midnight-ntwrk/wallet-sdk-dust-wallet';
import { CompiledContract } from '@midnight-ntwrk/compact-js';
import {
  ConsortiumMerkleTree,
  FileSystemZkConfigProvider,
  computeAdminCommitmentBytes,
  computeMemberLeafHex,
  hexToBytes32,
} from '../sdk/index.js';
import { Contract } from '../managed/cybershield/contract/index.js';

interface NetworkEndpoints {
  networkId: 'preview' | 'preprod';
  indexerHttpUrl: string;
  indexerWsUrl: string;
  nodeRpcWsUrl: string;
  faucetUrl: string;
}

interface WalletSnapshotCache {
  networkId: string;
  unshieldedAddress: string;
  savedAt: string;
  shielded: string;
  unshielded: string;
  dust: string;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = existsSync(resolve(HERE, '../../package.json'))
  ? resolve(HERE, '../../..')
  : resolve(HERE, '../..');
const MANAGED_CONTRACT_DIR = resolve(REPO_ROOT, 'contracts-midnight/managed/cybershield');

function resolveEndpoints(network: string): NetworkEndpoints {
  const normalized = network.toLowerCase();
  if (normalized === 'preprod') {
    return {
      networkId: 'preprod',
      indexerHttpUrl:
        process.env.MIDNIGHT_INDEXER_URL ?? 'https://midnight-preprod.blockfrost.io/api/v0',
      indexerWsUrl:
        process.env.MIDNIGHT_INDEXER_WS_URL ?? 'wss://midnight-preprod.blockfrost.io/api/v0/ws',
      nodeRpcWsUrl:
        process.env.MIDNIGHT_RPC_URL ?? 'wss://rpc.midnight-preprod.blockfrost.io',
      faucetUrl: 'https://faucet.preprod.midnight.network',
    };
  }

  return {
    networkId: 'preview',
    indexerHttpUrl:
      process.env.MIDNIGHT_INDEXER_URL ??
      'https://indexer.preview.midnight.network/api/v4/graphql',
    indexerWsUrl:
      process.env.MIDNIGHT_INDEXER_WS_URL ??
      'wss://indexer.preview.midnight.network/api/v4/graphql/ws',
    nodeRpcWsUrl: process.env.MIDNIGHT_RPC_URL ?? 'wss://rpc.preview.midnight.network',
    faucetUrl: 'https://faucet.preview.midnight.network',
  };
}

function loadWalletCache(
  cachePath: string,
  networkId: string,
  unshieldedAddress: string
): WalletSnapshotCache | null {
  if (!existsSync(cachePath)) {
    return null;
  }
  try {
    const parsed = JSON.parse(readFileSync(cachePath, 'utf8')) as WalletSnapshotCache;
    if (
      parsed.networkId === networkId &&
      parsed.unshieldedAddress === unshieldedAddress &&
      typeof parsed.shielded === 'string' &&
      typeof parsed.unshielded === 'string' &&
      typeof parsed.dust === 'string'
    ) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

async function saveWalletCache(
  cachePath: string,
  facade: WalletFacade,
  networkId: string,
  unshieldedAddress: string
): Promise<void> {
  const [shielded, unshielded, dust] = await Promise.all([
    facade.shielded.serializeState(),
    facade.unshielded.serializeState(),
    facade.dust.serializeState(),
  ]);
  const snapshot: WalletSnapshotCache = {
    networkId,
    unshieldedAddress,
    savedAt: new Date().toISOString(),
    shielded,
    unshielded,
    dust,
  };
  mkdirSync(dirname(cachePath), { recursive: true });
  writeFileSync(cachePath, JSON.stringify(snapshot), { encoding: 'utf8', mode: 0o600 });
}

async function main(): Promise<void> {
  const rawNetwork = process.env.MIDNIGHT_NETWORK ?? 'preview';
  const endpoints = resolveEndpoints(rawNetwork);
  const proofServerUrl = process.env.MIDNIGHT_PROOF_SERVER_URL ?? 'http://localhost:6300';
  const walletSeed = process.env.MIDNIGHT_WALLET_SEED;
  const adminSecretHex = process.env.MIDNIGHT_ADMIN_SECRET ?? '01'.repeat(32);
  const privateStatePassword =
    process.env.MIDNIGHT_PRIVATE_STATE_PASSWORD ?? 'CyberShield#Midnight9!';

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

  // 2. Derive Midnight HD wallet keys from 24-word mnemonic
  const masterSeed = bip39.mnemonicToSeedSync(walletSeed.trim());
  const seeds = WalletSeeds.fromMasterSeed(masterSeed);
  const keystore = createKeystore({ kind: 'schnorr', secret: seeds.unshielded }, endpoints.networkId);
  const unshieldedAddress = keystore.getBech32Address().toString();
  console.log(`[INFO] Network: ${endpoints.networkId}`);
  console.log(`[INFO] Unshielded Address: ${unshieldedAddress}`);

  const cachePath = resolve(REPO_ROOT, `wallets/.midnight-${endpoints.networkId}-cache.json`);
  const cachedSnapshot = loadWalletCache(cachePath, endpoints.networkId, unshieldedAddress);
  if (cachedSnapshot) {
    console.log(`[INFO] Restoring synced wallet snapshot from ${cachedSnapshot.savedAt}`);
  }

  // 3. Initialize WalletFacade
  const configuration = WalletFacade.resolveConfiguration({
    networkId: endpoints.networkId,
    indexerClientConnection: {
      indexerHttpUrl: endpoints.indexerHttpUrl,
      indexerWsUrl: endpoints.indexerWsUrl,
    },
    provingServerUrl: new URL(proofServerUrl),
    relayURL: new URL(endpoints.nodeRpcWsUrl),
    txHistoryStorage: new InMemoryTransactionHistoryStorage(WalletEntrySchema) as never,
    costParameters: {
      additionalFeeOverhead: 300_000_000_000_000n,
      feeBlocksMargin: 5,
    },
  });

  const facade = await WalletFacade.init({
    configuration,
    shielded: (cfg) =>
      cachedSnapshot
        ? ShieldedWallet(cfg).restore(cachedSnapshot.shielded)
        : ShieldedWallet(cfg).startWithSeed(seeds.shielded),
    unshielded: (cfg) =>
      cachedSnapshot
        ? UnshieldedWallet(cfg).restore(cachedSnapshot.unshielded)
        : UnshieldedWallet(cfg).startWithPublicKey(PublicKey.fromKeyStore(keystore)),
    dust: (cfg) =>
      cachedSnapshot
        ? DustWallet(cfg).restore(cachedSnapshot.dust)
        : DustWallet(cfg).startWithSeed(seeds.dust, LedgerParameters.initialParameters().dust),
  });

  try {
    await facade.start(seeds);
    console.log('[INFO] Syncing wallet state with Midnight indexer...');
    let lastLog = 0;
    const sub = facade.state().subscribe((s) => {
      const now = Date.now();
      if (now - lastLog >= 10000) {
        lastLog = now;
        const du = s.dust?.progress;
        const sh = s.shielded?.progress;
        console.log(
          `[SYNC] shielded=${sh?.appliedIndex ?? 0}/${sh?.highestRelevantWalletIndex ?? '?'} dust=${du?.appliedIndex ?? 0}/${du?.highestRelevantWalletIndex ?? '?'} dustBal=${s.dust?.balance(new Date()) ?? 0n}`
        );
      }
    });

    let synced;
    try {
      synced = await facade.waitForSyncedState();
    } finally {
      sub.unsubscribe();
    }

    await saveWalletCache(cachePath, facade, endpoints.networkId, unshieldedAddress);
    console.log(`[OK] Saved wallet snapshot to ${cachePath}`);

    const dustBalance = synced.dust.balance(new Date());
    console.log('[INFO] Unshielded balances:', synced.unshielded.balances);
    console.log(`[INFO] tDUST balance: ${dustBalance.toString()}`);

    if (dustBalance <= 0n) {
      console.error(
        `[ERROR] tDUST balance is 0 on ${endpoints.networkId}. Claim tokens at ${endpoints.faucetUrl} for ${unshieldedAddress} and ensure tDUST is generated before deploying.`
      );
      process.exit(1);
    }

    // 4. Build genesis consortium Merkle tree
    const adminCommitment = computeAdminCommitmentBytes(
      hexToBytes32(adminSecretHex, 'adminSecretHex')
    );
    const tree = new ConsortiumMerkleTree([
      computeMemberLeafHex('aa'.repeat(32)),
      computeMemberLeafHex('bb'.repeat(32)),
      computeMemberLeafHex('cc'.repeat(32)),
    ]);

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

    const zswapKeys = ZswapSecretKeys.fromSeed(seeds.shielded);
    const coinPublicKey = zswapKeys.coinPublicKey;
    const encryptionPublicKey = zswapKeys.encryptionPublicKey;

    const walletAndMidnightProvider = {
      supportedEras: ['v9'] as const,
      getCoinPublicKey: () => coinPublicKey,
      getEncryptionPublicKey: () => encryptionPublicKey,
      async balanceTx(provenTx: LedgerTransaction<'Finalized' | 'Unbound', 'v9'>, ttl?: Date) {
        const effectiveTtl = ttl ?? new Date(Date.now() + 300_000);
        const ledgerTx = provenTx.deserialize({ v9: Transaction });
        const unboundHandle = WalletTransaction.adopt(
          'Unbound',
          ledgerTx,
          configuration.forks.v9
        );
        const recipe = await facade.balanceUnboundTransaction(unboundHandle, {
          ttl: effectiveTtl,
        });
        const finalizedHandle = await facade.finalizeRecipe(recipe);
        return LedgerTransaction.fromBytes(
          'v9',
          'Finalized',
          finalizedHandle.serialize(),
          'balanceTx'
        );
      },
      async submitTx(balancedTx: LedgerTransaction<'Finalized', 'v9'>) {
        const ledgerTx = balancedTx.deserialize({ v9: Transaction });
        const finalizedHandle = WalletTransaction.adopt(
          'Finalized',
          ledgerTx,
          configuration.forks.v9
        );
        return facade.submitTransaction(finalizedHandle);
      },
    };

    const providers = {
      config: {
        networkId: endpoints.networkId,
        ttlSeconds: 300,
      },
      privateStateProvider: levelPrivateStateProvider({
        privateStateStoreName: 'cybershield-private-state',
        privateStoragePasswordProvider: () => privateStatePassword,
        accountId: coinPublicKey,
      }),
      publicDataProvider: indexerPublicDataProvider(
        endpoints.indexerHttpUrl,
        endpoints.indexerWsUrl
      ),
      zkConfigProvider: zkConfigProvider as never,
      proofProvider: httpClientProofProvider({
        url: proofServerUrl,
        zkConfigProvider: zkConfigProvider as never,
      }),
      walletProvider: walletAndMidnightProvider as never,
      midnightProvider: walletAndMidnightProvider as never,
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
    await facade.stop();
  }
}

main().catch((err) => {
  console.error('Deployment failed:', err);
  process.exit(1);
});
