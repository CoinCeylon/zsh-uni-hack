import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createProofServer } from '../src/proof-server.mjs';
import image from '../../frontend/lib/companion-proof-image.json' with { type: 'json' };

test('starts a cold proof server once for overlapping submissions and stops it on shutdown', async () => {
  let running = false;
  const commands = [];
  const supervisor = createProofServer({
    name: 'example-proof', port: 16300,
    isListening: async () => running,
    isHealthy: async () => running,
    docker: async (args) => {
      commands.push(args);
      if (args[0] === 'run') running = true;
      if (args[0] === 'stop') running = false;
    },
  });
  assert.equal(commands.length, 0);
  assert.deepEqual(await Promise.all([
    supervisor.withServer(async () => 'first'),
    supervisor.withServer(async () => 'second'),
  ]), ['first', 'second']);
  assert.equal(commands.filter(([operation]) => operation === 'run').length, 1);
  assert.ok(commands[0].includes('127.0.0.1:16300:6300'));
  const digest = image.split('@sha256:')[1];
  const mount = commands[0].indexOf('--mount');
  assert.ok(mount >= 0, 'proof parameters must persist between cold starts');
  assert.equal(commands[0][mount + 1], `type=volume,source=cybershield-midnight-params-${digest},target=/var/cache/midnight/zk-params`);
  await supervisor.close();
  assert.deepEqual(commands[1], ['stop', 'example-proof']);
});

test('refuses an existing listener instead of sending private inputs to it', async () => {
  const supervisor = createProofServer({
    port: 16300, isListening: async () => true, isHealthy: async () => true,
    docker: async () => assert.fail('must not start or stop an unrelated container'),
  });
  await assert.rejects(supervisor.withServer(async () => assert.fail('must not send witness')), /already in use/);
  await supervisor.close();
});

test('stops its container after a readiness timeout and allows another attempt', async () => {
  const commands = [];
  const supervisor = createProofServer({
    timeoutMs: 1, pollMs: 1, name: 'test-timeout', isListening: async () => false,
    isHealthy: async () => false, docker: async ([operation]) => { commands.push(operation); },
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    await assert.rejects(supervisor.withServer(async () => assert.fail('proof server is not ready')), /did not become ready/);
  }
  await supervisor.close();
  assert.deepEqual(commands, ['run', 'stop', 'run', 'stop']);
});
