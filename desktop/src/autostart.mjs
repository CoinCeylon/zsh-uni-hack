import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export async function enableAutostart(app, {
  platform = process.platform,
  executable = process.env.APPIMAGE ?? process.execPath,
  configHome = process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'),
} = {}) {
  if (platform === 'win32' || platform === 'darwin') {
    app.setLoginItemSettings({ openAtLogin: true });
    return;
  }
  if (platform === 'linux') {
    const directory = join(configHome, 'autostart');
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const quoted = executable.replaceAll('%', '%%').replace(/[\\`"$]/g, '\\$&').replaceAll('\\', '\\\\');
    await writeFile(join(directory, 'org.cybershield.companion.desktop'), [
      '[Desktop Entry]', 'Type=Application', 'Name=CyberShield Companion',
      `Exec="${quoted}"`, 'Terminal=false', '',
    ].join('\n'), { mode: 0o600 });
  }
}
