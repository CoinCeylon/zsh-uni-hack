import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  canonicalizeIoc,
  computeIocHash,
  defangIoc,
  refangIoc,
  toHourlyTimeWindow,
} from '../src/schemas/canonicalizer.js';

test('refangIoc and canonicalizeIoc normalize domains and URLs consistently with AI Engine', () => {
  assert.equal(refangIoc('hxxps://www[.]Example[.]com/'), 'https://www.Example.com/');
  assert.equal(canonicalizeIoc('hxxps://www.Example-Phish.com/', 'domain'), 'example-phish.com');
  assert.equal(canonicalizeIoc('example-phish[.]com.', 'domain'), 'example-phish.com');

  assert.equal(canonicalizeIoc('https://www.Example.com/', 'url'), 'example.com');
  assert.equal(
    canonicalizeIoc('hxxp://portal[.]example.org/auth?next=1', 'url'),
    'portal.example.org/auth?next=1'
  );
  assert.throws(() => canonicalizeIoc('not-a-domain', 'domain'));
  assert.throws(() => canonicalizeIoc('   ', 'domain'));
});

test('canonicalizeIoc handles IPv4, IPv6, file_hash, and ASN', () => {
  assert.equal(canonicalizeIoc('198[.]51[.]100[.]77', 'ip'), '198.51.100.77');
  assert.equal(canonicalizeIoc('2001:0db8:0000:0000:0000:0000:0000:0001', 'ip'), '2001:db8::1');
  assert.throws(() => canonicalizeIoc('999.999.1.1', 'ip'));

  const sha256 = 'A'.repeat(64);
  assert.equal(canonicalizeIoc(sha256, 'file_hash'), 'a'.repeat(64));
  assert.throws(() => canonicalizeIoc('deadbeef', 'file_hash'));

  assert.equal(canonicalizeIoc('as64512', 'asn'), 'AS64512');
  assert.throws(() => canonicalizeIoc('64512', 'asn'));
  assert.equal(canonicalizeIoc('Admin@Phish[.]example', 'email_pattern'), 'admin@phish.example');
});

test('defangIoc, computeIocHash, and toHourlyTimeWindow produce deterministic safe outputs', () => {
  assert.equal(defangIoc('example.com', 'domain'), 'example[.]com');
  assert.equal(defangIoc('example.com/login', 'url'), 'example[.]com/login');
  assert.equal(defangIoc('AS64512', 'asn'), 'AS64512');

  const expected = createHash('sha256').update('example.com').digest('hex');
  assert.equal(computeIocHash('example.com'), expected);

  assert.equal(
    toHourlyTimeWindow('2026-12-11T08:37:45.123Z'),
    '2026-12-11T08:00:00.000Z'
  );
  assert.throws(() => toHourlyTimeWindow('not-a-date'));
});
