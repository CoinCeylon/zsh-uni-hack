import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { THREAT_CATEGORIES } from '../src/types.js';
import { test } from 'node:test';
import { generateSalt, prepareCommitment } from '../src/commitment.js';
import { datumFields, decodeDatumFields } from '../src/datum.js';
import { CardanoError } from '../src/errors.js';
import { buildReceipt, validateReceipt } from '../src/receipt.js';
import { validateAnchorInput } from '../src/validation.js';

const input = Object.freeze({
  submissionId: 'submission-1',
  iocHash: 'AB'.repeat(32),
  category: 'phishing' as const,
  zkNullifier: 'CD'.repeat(32),
  timestamp: '2026-12-10T22:43:59.999Z',
});
const salt = '12'.repeat(32);
const txHash = 'ef'.repeat(32);

test('normalizes hex and preserves the exact submission ID', () => {
  assert.deepEqual(validateAnchorInput(input), {
    ...input, iocHash: input.iocHash.toLowerCase(), zkNullifier: input.zkNullifier.toLowerCase(),
  });
});

test('rejects untrusted inputs, malformed and unexpected properties', () => {
  const invalid = [null, [], 7, {}, {...input, submissionId: ''}, {...input, submissionId: ' '},
    {...input, iocHash: 'x'.repeat(64)}, {...input, iocHash: 'ab'}, {...input, zkNullifier: '1'},
    {...input, category: 'invalid'}, {...input, timestamp: '2026-02-30T10:00:00Z'},
    {...input, timestamp: '2026-12-10T22:00:00'}, {...input, timestamp: '1970-01-01T00:00:01Z'},
    {...input, contributor: 'Bank A'}, {...input, timestamp: 4}];
  for (const value of invalid) assert.throws(() => validateAnchorInput(value), CardanoError);
});

test('generates fresh 256-bit salts with lowercase hex encoding', () => {
  const first = generateSalt();
  const second = generateSalt();
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.match(second, /^[a-f0-9]{64}$/);
  assert.notEqual(first, second);
});

test('deterministically hashes the domain separator, salt and binary IOC hash', () => {
  const prepared = prepareCommitment(input, salt);
  const expected = createHash('sha256').update('CYBERSHIELD_IOC_COMMITMENT_V1\0')
    .update(Buffer.from(salt, 'hex')).update(Buffer.from(input.iocHash, 'hex')).digest('hex');
  assert.deepEqual(prepared, {
    submissionId: input.submissionId, iocCommitment: expected, category: 'phishing',
    timeWindow: '2026-12-10T22:00:00.000Z', timeWindowSeconds: 1796940000,
    zkNullifier: input.zkNullifier.toLowerCase(),
  });
  assert.equal(prepareCommitment(input, salt).iocCommitment, expected);
  assert.notEqual(prepareCommitment(input, '34'.repeat(32)).iocCommitment, expected);
  assert.throws(() => prepareCommitment(input, 'bad'), CardanoError);
});

test('uses UTC regardless of timestamp offset', () => {
  const offset = {...input, timestamp: '2026-12-11T04:13:59.999+05:30'};
  assert.deepEqual(prepareCommitment(offset, salt), prepareCommitment(input, salt));
});

test('datum fields match the Aiken constructor order and serialization types', () => {
  const prepared = prepareCommitment(input, salt);
  const fields = datumFields(prepared);
  assert.deepEqual(fields, [prepared.iocCommitment, Buffer.from('phishing').toString('hex'),
    BigInt(prepared.timeWindowSeconds), prepared.zkNullifier]);
  assert.throws(() => datumFields({...prepared, timeWindowSeconds: NaN}), CardanoError);
  assert.deepEqual(decodeDatumFields(fields), {
    iocCommitment: prepared.iocCommitment, category: prepared.category,
    timeWindowSeconds: prepared.timeWindowSeconds, zkNullifier: prepared.zkNullifier,
  });
  for (const value of [[], [...fields, 'x'], ['ab', ...fields.slice(1)],
    [fields[0], '00', fields[2], fields[3]], [fields[0],fields[1],0n,fields[3]],
    [fields[0],fields[1],1n,fields[3]], [fields[0],fields[1],Number(fields[2]),fields[3]]]) {
    assert.throws(() => decodeDatumFields(value), CardanoError);
  }
});

test('receipt satisfies the shared schema, including privacy and timestamps', () => {
  const prepared = prepareCommitment(input, salt);
  const receipt = buildReceipt(prepared, txHash, '2026-12-10T23:05:00Z');
  assert.deepEqual(validateReceipt(receipt), receipt);
  const schema = JSON.parse(readFileSync(new URL('../../../schemas/receipt.schema.json', import.meta.url), 'utf8'));
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.properties.category.enum, [...THREAT_CATEGORIES]);
  for (const key of schema.required as string[]) assert.ok(Object.hasOwn(receipt, key));
  for (const key of Object.keys(receipt)) assert.ok(Object.hasOwn(schema.properties, key));
  for (const key of ['iocCommitment', 'zkNullifier', 'txHash'] as const) {
    assert.match(receipt[key], new RegExp(schema.properties[key].pattern));
  }
  const {explorerUrl: _url, ...withoutExplorer} = receipt;
  assert.deepEqual(validateReceipt(withoutExplorer), withoutExplorer);
  assert.deepEqual(Object.keys(receipt).sort(), ['receiptId', 'submissionId','iocCommitment','category',
    'timeWindow','zkNullifier','txHash','explorerUrl','anchoredAt'].sort());
  assert.equal(receipt.explorerUrl, `https://preprod.cardanoscan.io/transaction/${txHash}`);
  assert.equal(receipt.receiptId, buildReceipt(prepared, txHash, '2026-12-10T23:07:00Z').receiptId);
  assert.ok(!JSON.stringify(receipt).includes(salt));
  assert.ok(!JSON.stringify(receipt).includes(input.iocHash.toLowerCase()));
  for (const value of [null, {}, {...receipt, salt}, {...receipt, receiptId: ''}, {...receipt, txHash: 'ab'},
    {...receipt, category: 'otherbad'}, {...receipt, anchoredAt: 'not a date'},
    {...receipt, timeWindow: '2026-12-10T22:01:00Z'}, {...receipt, explorerUrl: 'not a URL'}]) {
    assert.throws(() => validateReceipt(value), CardanoError);
  }
});
