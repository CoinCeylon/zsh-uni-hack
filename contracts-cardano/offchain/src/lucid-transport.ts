import { Koios, Lucid, getAddressDetails } from '@lucid-evolution/lucid';
import { CardanoError } from './errors.js';
import { PREPROD_API, readPreprodConfig } from './config.js';
import { createAnchorBuilder } from './anchor-builder.js';
import { inspectKoiosEvidence } from './koios-inspection.js';
import type { AnchorTransport, AnchorStatus } from './anchor.js';

async function getJson(token: string | undefined, path: string, body?: unknown): Promise<unknown> {
  try {
    const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) };
    const response = await fetch(`${PREPROD_API}${path}`, { headers, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error('HTTP error');
    return await response.json();
  } catch {
    throw new CardanoError('PROVIDER', 'Cardano provider request failed', { retryable: true });
  }
}
/** Instantiate the Preprod relayer. Never use mainnet or a contributor wallet. */
export async function createLucidTransport(blueprint: unknown, env: NodeJS.ProcessEnv = process.env): Promise<AnchorTransport> {
  const config = readPreprodConfig(env);
  const provider = new Koios(PREPROD_API, config.token);
  const lucid = await Lucid(provider, 'Preprod').catch(() => {
    throw new CardanoError('PROVIDER', 'Unable to initialize Preprod provider', { retryable: true });
  });
  let address: string;
  try {
    lucid.selectWallet.fromSeed(config.mnemonic);
    address = await lucid.wallet().address();
  } catch { throw new CardanoError('CONFIGURATION', 'Unable to initialize testnet relayer wallet'); }
  const credential = getAddressDetails(address).paymentCredential;
  if (credential?.type !== 'Key' || credential.hash !== config.relayerKeyHash) throw new CardanoError('CONFIGURATION', 'Wallet does not match configured relayer identity');
  const builder = createAnchorBuilder(blueprint, config.relayerKeyHash, lucid, address);
  return {
    build: builder.build,
    async submit(signed) {
      try {
        const hash = await provider.submitTx(signed.cbor);
        if (hash !== signed.txHash) throw new Error('Transaction hash mismatch');
      } catch { throw new CardanoError('PROVIDER', 'Cardano transaction submission not acknowledged', { retryable: true }); }
    },
    async inspect(hash, commitment): Promise<AnchorStatus> {
      if (!/^[a-f0-9]{64}$/.test(hash)) throw new CardanoError('INVALID_INPUT', 'Invalid transaction hash');
      const evidence = await getJson(config.token, '/tx_cbor', { _tx_hashes: [hash] });
      return inspectKoiosEvidence(evidence, hash, { asset: builder.policyId + commitment.iocCommitment, address: builder.registryAddress,
        matchesDatum: cbor => builder.matchesDatum(cbor, commitment) });
    },
    async health() {
      const health = await getJson(config.token, '/tip');
      return Array.isArray(health) && health.length > 0;
    },
  };
}
