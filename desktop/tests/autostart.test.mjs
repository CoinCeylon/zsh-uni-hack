import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { enableAutostart } from '../src/autostart.mjs';

test('registers one Linux login entry and safely quotes paths containing spaces', async (t) => {
  const configHome = mkdtempSync(join(tmpdir(), 'cybershield-login-'));
  t.after(() => rmSync(configHome, { recursive: true, force: true }));
  const executable = '/opt/CyberShield Companion.AppImage';
  for (let attempt = 0; attempt < 2; attempt++) {
    await enableAutostart({}, { platform: 'linux', executable, configHome });
  }
  const entry = readFileSync(join(configHome, 'autostart', 'org.cybershield.companion.desktop'), 'utf8');
  assert.match(entry, /^Exec="\/opt\/CyberShield Companion\.AppImage"$/m);
  assert.match(entry, /^Terminal=false$/m);
});

test('registers Electron login items on Windows and macOS', async () => {
  const calls = [];
  const app = { setLoginItemSettings: (settings) => calls.push(settings) };
  await enableAutostart(app, { platform: 'win32' });
  await enableAutostart(app, { platform: 'darwin' });
  assert.deepEqual(calls, [{ openAtLogin: true }, { openAtLogin: true }]);
});
