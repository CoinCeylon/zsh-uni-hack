import { CML } from '@lucid-evolution/lucid';
import { CardanoError } from './errors.js';
import type { AnchorStatus } from './anchor.js';

interface ExpectedEvidence {
  readonly asset: string;
  readonly address: string;
  readonly matchesDatum: (datum: string) => boolean;
}
function fail(): never { throw new CardanoError('INTEGRITY', 'Cardano anchor integrity verification failed'); }
/** Check historical, on-chain mint evidence directly from the transaction CBOR. */
export function inspectKoiosEvidence(response: unknown, hash: string, expected: ExpectedEvidence): AnchorStatus {
  if (!Array.isArray(response)) return fail();
  if (response.length === 0) return {status: 'pending'};
  const row = response[0] as Record<string, unknown> | undefined;
  if (response.length !== 1 || !row || row.tx_hash !== hash ||
      ('valid_contract' in row && row.valid_contract !== true) ||
      typeof row.tx_timestamp !== 'number' || !Number.isSafeInteger(row.tx_timestamp) || row.tx_timestamp <= 0) return fail();
  const cbor = row.cbor ?? row.tx_cbor;
  if (typeof cbor !== 'string' || !/^(?:[a-fA-F0-9]{2})+$/.test(cbor)) return fail();
  try {
    const tx = CML.Transaction.from_cbor_hex(cbor);
    const body = tx.body();
    if (!tx.is_valid() || CML.hash_transaction(body).to_hex() !== hash) return fail();
    const policy = CML.ScriptHash.from_hex(expected.asset.slice(0, 56));
    const asset = CML.AssetName.from_hex(expected.asset.slice(56));
    // A transfer of an existing token cannot satisfy this exact mint check.
    if (body.mint()?.get(policy, asset) !== 1n) return fail();
    const outputs = body.outputs();
    let matching = 0;
    for (let i = 0; i < outputs.len(); i++) {
      const output = outputs.get(i);
      const quantity = output.amount().multi_asset().get(policy, asset) ?? 0n;
      if (!quantity) continue;
      const datum = output.datum()?.as_datum();
      if (quantity !== 1n || output.address().to_bech32() !== expected.address || !datum ||
          !expected.matchesDatum(datum.to_cbor_hex())) return fail();
      matching++;
    }
    if (matching !== 1) return fail();
    const date = new Date(row.tx_timestamp * 1000);
    if (!Number.isFinite(date.getTime())) return fail();
    return {status:'confirmed', anchoredAt:date.toISOString()};
  } catch { return fail(); }
}
