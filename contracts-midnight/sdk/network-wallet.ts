import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as bip39 from '@scure/bip39';
import { LedgerParameters, Transaction, ZswapSecretKeys } from '@midnightntwrk/midnight-js-protocol/v9';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { LedgerTransaction } from '@midnightntwrk/midnight-js-types';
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

export function resolveEndpoints(network: string): NetworkEndpoints {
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
  } catch (error) {
    throw new Error('Cannot read the Midnight wallet snapshot.', { cause: error });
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

export async function createNetworkWallet(
  walletSeed: string,
  endpoints: NetworkEndpoints,
  proofServerUrl: string,
) {
  // 2. Derive Midnight HD wallet keys from 24-word mnemonic
  const masterSeed = bip39.mnemonicToSeedSync(walletSeed.trim());
  const seeds = WalletSeeds.fromMasterSeed(masterSeed);
  const keystore = createKeystore({ kind: 'schnorr', secret: seeds.unshielded }, endpoints.networkId);
  const unshieldedAddress = keystore.getBech32Address().toString();
  console.log(`[INFO] Network: ${endpoints.networkId}`);
  console.log(`[INFO] Unshielded Address: ${unshieldedAddress}`);

  const cachePath = process.env.MIDNIGHT_WALLET_CACHE_PATH ?? resolve(REPO_ROOT, `wallets/.midnight-${endpoints.networkId}-cache.json`);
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
    if (synced.dust.balance(new Date()) <= 0n) throw new Error('The Preview relayer wallet needs DUST.');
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


    return {
      provider: walletAndMidnightProvider,
      publicData: indexerPublicDataProvider(endpoints.indexerHttpUrl, endpoints.indexerWsUrl),
      async close() {
        try { await saveWalletCache(cachePath, facade, endpoints.networkId, unshieldedAddress); }
        finally { await facade.stop(); }
      },
    };
  } catch (error) {
    await facade.stop();
    throw error;
  }
}
