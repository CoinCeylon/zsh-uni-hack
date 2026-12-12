import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadSettings, parseSetupFile, saveOrigin, validateOrigin } from '../src/setup-config.mjs';
import { createDockerSetup, isLocalDockerEndpoint } from '../src/docker-setup.mjs';
import { hasSecureStorage } from '../src/credentials.mjs';
import image from '../../frontend/lib/companion-proof-image.json' with { type: 'json' };

test('accepts exact hosted and local origins and validates the web handoff shape', () => {
  const setup = { version: 1, origin: 'https://shield.example.test:8443' };
  assert.deepEqual(parseSetupFile(JSON.stringify(setup)), setup);
  assert.equal(validateOrigin('http://127.0.0.1:3000'), 'http://127.0.0.1:3000');
  for (const origin of ['http://shield.example.test', 'https://shield.example.test/', 'https://shield.example.test/?a=b',
    'https://user@shield.example.test', 'file:///tmp/test', 'https://shield.example.test#x']) {
    assert.throws(() => validateOrigin(origin), /origin/i);
  }
  assert.throws(() => parseSetupFile(JSON.stringify({ ...setup, memberPort: 1234 })));
  assert.throws(() => parseSetupFile(JSON.stringify({ ...setup, version: 2 })));
});

test('persists the confirmed origin without overwriting managed fields or credentials', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cybershield-config-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'companion.json');
  const origin = 'https://shield.example.test:8443';
  const credential = join(dir, 'member-secret.enc');
  await writeFile(credential, 'existing credential fixture');
  await saveOrigin(path, { memberPort: 16301 }, origin);
  const { config, saved } = await loadSettings(path, { CYBERSHIELD_PROOF_PORT: '16300' });
  assert.deepEqual(saved, { memberPort: 16301, origin });
  assert.equal(config.proofPort, 16300);
  assert.equal(await readFile(credential, 'utf8'), 'existing credential fixture');
  await assert.rejects(loadSettings(path, { CYBERSHIELD_PROOF_PORT: '16301' }), /distinct ports/);
});

test('requires encryption and rejects Linux fallback storage', () => {
  const secure = { isEncryptionAvailable: () => true };
  assert.equal(hasSecureStorage(secure, 'darwin'), true);
  assert.equal(hasSecureStorage({ isEncryptionAvailable: () => false }, 'win32'), false);
  assert.equal(hasSecureStorage({ ...secure, getSelectedStorageBackend: () => 'basic_text' }, 'linux'), false);
});

test('accepts Docker sockets on Linux, macOS and Windows and rejects remote contexts', () => {
  for (const endpoint of ['unix:///var/run/docker.sock', 'unix:///Users/analyst/.docker/run/docker.sock',
    'npipe:////./pipe/dockerDesktopLinuxEngine']) assert.equal(isLocalDockerEndpoint(endpoint), true);
  for (const endpoint of ['ssh://remote.example.test', 'tcp://127.0.0.1:2375', 'npipe:////host/pipe/docker_engine',
    'unix://host/docker.sock']) assert.equal(isLocalDockerEndpoint(endpoint), false);
});

test('prepares the pinned proof image only when needed, without starting a container', async () => {
  const calls = [];
  let pulled = false;
  const docker = createDockerSetup({
    env: { DOCKER_HOST: 'unix:///var/run/docker.sock' },
    run: async (_executable, args) => {
      calls.push(args);
      if (args[0] === 'info') return 'linux';
      if (args[0] === 'pull') { pulled = true; return ''; }
      if (args[0] === 'image' && !pulled) throw new Error('Image missing');
      return '';
    },
  });
  await docker.prepare();
  await docker.prepare();
  assert.deepEqual(calls.filter(([verb]) => verb === 'pull'), [['pull', image]]);
  assert.equal(calls.some(([verb]) => verb === 'run'), false);
});

test('rejects remote Docker and non-Linux engines before pulling', async () => {
  const remote = createDockerSetup({
    env: { DOCKER_HOST: 'ssh://remote.example.test' },
    run: async () => assert.fail('Remote Docker must not be contacted'),
  });
  await assert.rejects(remote.prepare(), /local Docker context/i);
  const windows = createDockerSetup({ env: { DOCKER_HOST: 'npipe:////./pipe/docker_engine' }, run: async () => 'windows' });
  await assert.rejects(windows.prepare(), /Linux containers/i);
});

test('selects the startup command for each supported operating system', async () => {
  for (const platform of ['win32', 'darwin', 'linux']) {
    const invocations = [];
    const docker = createDockerSetup({ platform, env: {}, run: async (...args) => invocations.push(args) });
    await docker.start();
    const [[command, args]] = invocations;
    const expected = platform === 'linux'
      ? ['systemctl', ['--user', 'start', 'docker.service']]
      : ['docker', ['desktop', 'start', '--detach']];
    assert.deepEqual([command, args], expected);
  }
});
