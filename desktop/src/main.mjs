import { app, dialog, Menu, nativeImage, safeStorage, Tray } from 'electron';
import { access } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createMemberProver, memberProverOrigins } from '../../backend/scripts/member-prover-service.ts';
import { fileCredential } from '../../backend/scripts/member-credential.ts';
import { enableAutostart } from './autostart.mjs';
import { encryptedCredential, hasSecureStorage } from './credentials.mjs';
import { createProofServer } from './proof-server.mjs';
import { createDockerSetup } from './docker-setup.mjs';
import { loadSettings, saveOrigin } from './setup-config.mjs';
import { showSetupWindow } from './setup-window.mjs';

function icon() {
  const pixels = Buffer.alloc(16 * 16 * 4);
  for (let y = 1; y < 15; y++) {
    const edge = y < 8 ? 2 : Math.floor((y - 8) * 0.85) + 2;
    for (let x = edge; x < 16 - edge; x++) {
      const offset = (y * 16 + x) * 4;
      pixels.set([177, 193, 36, 255], offset);
    }
  }
  return nativeImage.createFromBitmap(pixels, { width: 16, height: 16 });
}

let server;
let proof;
let tray;
let setupWindow;
let openSetup;
let quitting = false;

async function startProver(config, docker) {
  const directory = app.getPath('userData');
  const legacy = process.platform === 'linux'
    ? fileCredential(process.env.MEMBER_PROVER_HOME ?? join(homedir(), '.local', 'share', 'cybershield'))
    : undefined;
  proof = createProofServer({
    port: config.proofPort, idleMs: config.idleMs, docker: docker.exec,
  });
  const member = createMemberProver({
    port: config.memberPort,
    allowedOrigins: memberProverOrigins(config.origin),
    deviceSecret: encryptedCredential(directory, safeStorage, legacy),
    proofServerUrl: 'http://127.0.0.1:' + config.proofPort,
    withProofServer: proof.withServer,
  });

  server = await new Promise((resolve, reject) => {
    const listener = member.listen(config.memberPort, '127.0.0.1', () => {
      listener.removeListener('error', reject);
      resolve(listener);
    });
    listener.once('error', reject);
  });
  console.info('CyberShield companion listening on 127.0.0.1:' + config.memberPort);
}

function updateTray() {
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: server ? 'Member prover ready' : 'Setup required', enabled: false },
    { label: server ? 'Docker setup' : 'Open setup', click: () => openSetup() },
    { label: 'Quit CyberShield Companion', click: () => app.quit() },
  ]));
}

async function boot() {
  const directory = app.getPath('userData');
  const settingsPath = join(directory, 'companion.json');
  let { config, saved } = await loadSettings(settingsPath);
  const docker = createDockerSetup({ executable: config.dockerExecutable });
  const previousLocalEnrollment = await access(join(directory, 'member-secret.enc')).then(() => true, (error) => {
    if (error.code === 'ENOENT') return false;
    throw error;
  });
  openSetup = () => {
    if (setupWindow && !setupWindow.isDestroyed()) {
      setupWindow.show();
      setupWindow.focus();
      return;
    }
    setupWindow = showSetupWindow({
      origin: config.origin ?? (previousLocalEnrollment ? 'http://localhost:3000' : undefined),
      docker,
      secureStorageAvailable: () => hasSecureStorage(safeStorage),
      onFinish: async (origin) => {
        if (server) return;
        saved = await saveOrigin(settingsPath, saved, origin);
        config = { ...config, origin };
        await startProver(config, docker);
        updateTray();
      },
    });
  };
  tray = new Tray(icon());
  tray.setToolTip('CyberShield Companion');
  tray.on('click', () => { if (!server) openSetup(); });
  if (config.origin || previousLocalEnrollment) await startProver(config, docker);
  updateTray();
  if (!server) openSetup();
  if (app.isPackaged) await enableAutostart(app);
}

if (process.env.CYBERSHIELD_COMPANION_PROFILE) {
  app.setPath('userData', process.env.CYBERSHIELD_COMPANION_PROFILE);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('window-all-closed', () => {});
  app.on('second-instance', () => openSetup?.());
  app.on('activate', () => { if (!server) openSetup?.(); });
  app.on('before-quit', (event) => {
    if (quitting) return;
    event.preventDefault();
    quitting = true;
    setupWindow?.destroy();
    tray?.destroy();
    server?.close();
    void Promise.resolve(proof?.close()).finally(() => app.quit());
  });
  process.once('SIGTERM', () => app.quit());
  process.once('SIGINT', () => app.quit());
  app.whenReady().then(boot).catch((error) => {
    const message = error.code === 'EADDRINUSE' ? 'The local member prover port is already in use.' : error.message;
    console.error('CyberShield Companion:', message);
    if (app.isPackaged) dialog.showErrorBox('CyberShield Companion', message);
    app.exit(1);
  });
}
