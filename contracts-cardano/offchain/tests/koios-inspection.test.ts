import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CML } from '@lucid-evolution/lucid';
import { inspectKoiosEvidence } from '../src/koios-inspection.js';
const policyId = 'a'.repeat(56), name = 'b'.repeat(64);
const policy = CML.ScriptHash.from_hex(policyId), asset = CML.AssetName.from_hex(name);
const address = CML.Address.from_hex('70' + 'c'.repeat(56));
const expected = { asset: policyId + name, address: address.to_bech32(), matchesDatum: (datum: string) => datum === 'd87980' };
function fixture(minted = 1n, valid = true) {
  const ma = CML.MultiAsset.new(); ma.set(policy, asset, 1n);
  const outputs = CML.TransactionOutputList.new();
  outputs.add(CML.TransactionOutput.new(address, CML.Value.new(2_000_000n, ma), CML.DatumOption.new_datum(CML.PlutusData.from_cbor_hex('d87980'))));
  const body = CML.TransactionBody.new(CML.TransactionInputList.new(), outputs, 200000n);
  if (minted !== 0n) { const mint = CML.Mint.new(); mint.set(policy, asset, minted); body.set_mint(mint); }
  const tx = CML.Transaction.new(body, CML.TransactionWitnessSet.new(), valid);
  const hash = CML.hash_transaction(body).to_hex();
  return { hash, row: { tx_hash: hash, tx_timestamp: 1760000000, cbor: tx.to_cbor_hex(), valid_contract: valid } };
}
test('accepts original mint and exact output datum from historical Koios CBOR', () => {
  const { hash, row } = fixture();
  assert.equal(inspectKoiosEvidence([row], hash, expected).status, 'confirmed');
  assert.equal(inspectKoiosEvidence([], hash, expected).status, 'pending');
});
test('rejects transfers, failed scripts, wrong hash or datum', () => {
  for (const [mint, valid] of [[0n, true], [2n, true], [1n, false]] as const) {
    const {hash,row} = fixture(mint,valid);
    assert.throws(() => inspectKoiosEvidence([row], hash, expected), /integrity/i);
  }
  const {hash,row} = fixture();
  assert.throws(() => inspectKoiosEvidence([row], 'd'.repeat(64), expected), /integrity/i);
  assert.throws(() => inspectKoiosEvidence([row], hash, {...expected,matchesDatum:()=>false}), /integrity/i);
});
