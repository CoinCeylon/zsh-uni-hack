import assert from 'node:assert/strict';
import { test } from 'node:test';
import { companionSiteSetupHref, detectCompanionPlatform, isCompanionPlatform } from '../lib/companion-platform.ts';

test('the web handoff includes the exact frontend origin and a schema version', async () => {
  const origin = 'https://shield.example.test:8443';
  const href = companionSiteSetupHref(origin);
  assert.deepEqual(await (await fetch(href)).json(), { version: 1, origin });
  assert.ok(companionSiteSetupHref('http://localhost:3000'));
  assert.equal(companionSiteSetupHref('http://shield.example.test'), undefined);
});

test('selects the tested Linux and Windows desktop architectures', () => {
  assert.equal(detectCompanionPlatform('Mozilla/5.0 (X11; Linux x86_64; rv:140.0)'), 'linux-x64');
  assert.equal(detectCompanionPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'windows-x64');
});

test('leaves Apple architecture choice to the user when the browser omits it', () => {
  assert.equal(detectCompanionPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), null);
  assert.equal(detectCompanionPlatform('Mozilla/5.0 (Macintosh; Apple Silicon)'), 'macos-arm64');
});

test('never offers an automatic desktop binary on mobile or an unsupported architecture', () => {
  assert.equal(detectCompanionPlatform('Mozilla/5.0 (Linux; Android 16; Pixel)'), null);
  assert.equal(detectCompanionPlatform('Mozilla/5.0 (X11; Linux aarch64)'), null);
  assert.equal(detectCompanionPlatform('Mozilla/5.0 (Windows NT 10.0; arm64)'), null);
  assert.equal(detectCompanionPlatform('Mozilla/5.0 (CrOS x86_64 15979.0.0)'), null);
  assert.equal(isCompanionPlatform('../secret'), false);
});
