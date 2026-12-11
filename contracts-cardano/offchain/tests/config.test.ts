import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPreprodConfig, readValidatorCode } from '../src/config.js';
const env = { CARDANO_NETWORK: 'Preprod', 
  CARDANO_WALLET_MNEMONIC: Array(24).fill('word').join(' '), CARDANO_RELAYER_KEY_HASH: 'a'.repeat(56) };
test('requires explicit Preprod and configured relayer identity', () => {
  assert.equal(readPreprodConfig(env).relayerKeyHash, env.CARDANO_RELAYER_KEY_HASH);
  assert.throws(() => readPreprodConfig({...env, CARDANO_NETWORK:'Mainnet'}), /Preprod/);
  assert.equal(readPreprodConfig(env).token, undefined);
  assert.equal(readPreprodConfig({...env, KOIOS_API_TOKEN:'optional-token'}).token, 'optional-token');
  assert.throws(() => readPreprodConfig({...env, CARDANO_RELAYER_KEY_HASH:''}), /relayer/i);
  assert.throws(() => readPreprodConfig({...env, CARDANO_WALLET_MNEMONIC:''}), /mnemonic/i);
});
test('rejects missing or wrong blueprint entries', () => {
  const blueprint = { validators: [{ title:'ioc_registry.ioc_registry.spend', compiledCode:'1234', parameters:[{}] }] };
  assert.equal(readValidatorCode(blueprint, 'ioc_registry.ioc_registry.spend', 1), '1234');
  assert.throws(() => readValidatorCode(blueprint,'missing',1), /blueprint/i);
  assert.throws(() => readValidatorCode(blueprint,'ioc_registry.ioc_registry.spend',2), /blueprint/i);
});
