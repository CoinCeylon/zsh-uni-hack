import { BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { fileURLToPath } from 'node:url';
import { dockerGuides } from './docker-setup.mjs';
import { parseSetupFile } from './setup-config.mjs';

const asset = (name) => fileURLToPath(new URL(name, import.meta.url));
const channels = ['setup:status', 'setup:choose', 'setup:docker', 'setup:guide', 'setup:start-docker', 'setup:finish'];

export function showSetupWindow({ origin, suggestedOrigin, startupIssue, docker, secureStorageAvailable, onFinish }) {
  const window = new BrowserWindow({
    title: 'CyberShield Companion Setup',
    width: 590,
    height: 590,
    minWidth: 420,
    minHeight: 470,
    backgroundColor: '#211813',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: asset('./setup-preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  let selected = origin ?? suggestedOrigin;
  let ready = Boolean(startupIssue);
  let busy = false;
  const contents = window.webContents;
  const notify = (message) => { if (!contents.isDestroyed()) contents.send('setup:progress', message); };
  const actions = [
    () => ({ origin: selected, configured: Boolean(origin), ready, startupIssue }),
    (siteFile) => {
      if (busy) return { error: 'Wait for the current setup step to finish.' };
      if (origin) return { origin };
      try {
        const next = parseSetupFile(siteFile).origin;
        if (next !== selected) ready = false;
        selected = next;
        return { origin: selected };
      } catch {
        return { error: 'The setup file is invalid. Download a fresh site configuration from CyberShield.' };
      }
    },
    async () => {
      if (busy || !selected) return { error: 'Choose your CyberShield site first.' };
      busy = true;
      ready = false;
      try {
        await docker.prepare(notify);
        ready = true;
        return { ready };
      } catch (error) {
        return { error: error.message };
      } finally {
        busy = false;
      }
    },
    async () => {
      await shell.openExternal(dockerGuides[process.platform]);
      return {};
    },
    async () => {
      try {
        await docker.start();
        return {};
      } catch (error) {
        return { error: error.message };
      }
    },
    async () => {
      if (busy || !selected || !ready) return { error: 'Complete the site and Docker checks first.' };
      if (!secureStorageAvailable()) return { error: 'Unlock your OS credential store and try again. On Linux, make sure a desktop keyring is running.' };
      busy = true;
      try {
        await onFinish(selected);
        return { complete: true };
      } catch (error) {
        console.error('CyberShield companion setup:', error.message);
        return { error: error.code === 'EADDRINUSE'
          ? error.message
          : 'Setup could not be completed. Check that this account can save its companion settings and try again.' };
      } finally {
        busy = false;
      }
    },
  ];

  for (const [index, channel] of channels.entries()) {
    ipcMain.handle(channel, async (event, input) => {
      if (event.sender !== contents || event.senderFrame !== contents.mainFrame) {
        return { error: 'This action is only available in the setup wizard.' };
      }
      try {
        return await actions[index](input);
      } catch (error) {
        console.error('CyberShield companion setup:', error.message);
        return { error: 'This setup step failed. Try again.' };
      }
    });
  }

  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event) => event.preventDefault());
  window.on('close', (event) => { if (busy) event.preventDefault(); });
  window.once('closed', () => { for (const channel of channels) ipcMain.removeHandler(channel); });
  window.once('ready-to-show', () => window.show());
  void window.loadFile(asset('./setup.html')).catch((error) => {
    console.error('Could not load CyberShield setup:', error.message);
    dialog.showErrorBox('CyberShield Companion', 'The setup window could not load. Reinstall the companion and try again.');
    window.destroy();
  });
  return {
    window,
    offerOrigin(next) {
      if (selected || !next) return;
      selected = next;
      contents.send('setup:site', selected);
    },
  };
}
