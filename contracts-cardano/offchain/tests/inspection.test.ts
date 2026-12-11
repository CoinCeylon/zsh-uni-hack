import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectAnchorEvidence } from '../src/inspection.js';

const asset = 'a'.repeat(56) + 'b'.repeat(64);
const address = 'addr_test_registry';
const datum = 'd87980';
const output = { address, inline_datum: datum, amount: [{ unit: asset, quantity: '1' }] };
const transaction = { valid_contract: true, block_time: 1760000000 };
const params = { asset, address, datum, matchesDatum: (actual: string) => actual === datum };
test('accepts only original mint with matching datum and registry address', () => {
  assert.deepEqual(inspectAnchorEvidence(transaction, { inputs: [], outputs: [output] }, params),
    { status: 'confirmed', anchoredAt: new Date(transaction.block_time * 1000).toISOString() });
});
test('rejects marker transfer, wrong datum, wrong address and invalid contract', () => {
  for (const [tx, utxos] of [
    [transaction, { inputs: [output], outputs: [output] }],
    [transaction, { inputs: [], outputs: [{ ...output, inline_datum: '00' }] }],
    [transaction, { inputs: [], outputs: [{ ...output, address: 'wrong' }] }],
    [{ ...transaction, valid_contract: false }, { inputs: [], outputs: [output] }],
    [transaction, { inputs: [], outputs: [output, output] }],
  ] as const) assert.throws(() => inspectAnchorEvidence(tx, utxos, params), /integrity|anchor/i);
});
