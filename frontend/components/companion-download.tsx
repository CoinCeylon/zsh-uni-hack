'use client';

import { useId, useState } from 'react';
import { companionPlatforms, companionSiteSetupHref, companionWindowsSetupHref, detectCompanionPlatform, isCompanionPlatform, type CompanionDownloads, type CompanionPlatform } from '../lib/companion-platform';
import { useResource } from './resources';
import { ErrorNotice } from './ui';

type ReleaseInfo = { downloads: CompanionDownloads; linuxFilename: string };

function Command({ children }: { children: string }) {
  return <pre className="companion-command" tabIndex={0}><code>{children}</code></pre>;
}

export function CompanionDownload({ id, compact = false }: { id: string; compact?: boolean }) {
  const selectId = useId();
  const { data, error } = useResource<ReleaseInfo>('companion');
  const [platform, setPlatform] = useState<CompanionPlatform | null>(() =>
    typeof navigator === 'undefined' ? null : detectCompanionPlatform(navigator.userAgent));

  const download = platform ? data?.downloads[platform] : undefined;
  const linux = platform === 'linux-x64';
  const mac = platform?.startsWith('macos-');
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const siteSetup = companionSiteSetupHref(origin);
  const windowsSetup = platform === 'windows-x64' ? companionWindowsSetupHref(origin) : undefined;
  const linuxFilename = data?.linuxFilename ?? '';

  const macHelp = (!platform || mac) && <p>On a Mac, open Apple menu → About This Mac. Choose Apple silicon if it shows an Apple chip, or Intel if it shows an Intel processor.</p>;
  const guide = platform && download && <ol className="companion-steps">
        <li>
          <strong>Install and open the companion</strong>
          {linux ? <>
            <p>Move the AppImage to a permanent folder. Mark it as executable in the file manager and open it, or run these commands from that folder. Use the downloaded filename if it differs.</p>
            <Command>{'chmod +x "' + linuxFilename + '"\n"./' + linuxFilename + '"'}</Command>
            <details>
              <summary>Ubuntu sandbox or AppImage startup error</summary>
              <p>If Ubuntu reports a Chromium sandbox or missing FUSE error, use the bundled setup script from a terminal in an empty folder containing the AppImage. This step requires administrator access.</p>
              <Command>{'./"' + linuxFilename + '" --appimage-extract\nsudo bash squashfs-root/resources/setup/linux/install-ubuntu-sandbox.sh "$PWD/squashfs-root"\n/opt/cybershield-companion/cybershield-companion'}</Command>
              <p>The script installs an application-specific sandbox policy. For FUSE errors on other distributions, see <a href="https://docs.appimage.org/user-guide/troubleshooting/fuse.html" target="_blank" rel="noreferrer">AppImage startup troubleshooting</a>.</p>
            </details>
          </> : <p>{platform === 'windows-x64' ? 'Run the downloaded Windows installer, then open CyberShield Companion.' : 'Open the downloaded disk image, copy CyberShield Companion to Applications, and open it.'}</p>}
          <p>The setup wizard opens on first launch.</p>
        </li>
        <li>
          <strong>Connect the companion to this site</strong>
          {windowsSetup && <p><a href={windowsSetup}>Open companion for this site</a>. Confirm the displayed site matches this page.</p>}
          {siteSetup
            ? <p>{windowsSetup && 'If the link does not open the companion, '}<a href={siteSetup} download="CyberShield-site.cybershield">{windowsSetup ? 'download site configuration' : 'Download site configuration'}</a> and open it in the wizard.{!windowsSetup && ' Confirm the displayed site matches this page.'}</p>
            : <p>Open the HTTPS address for this CyberShield site to download its configuration.</p>}
        </li>
        <li>
          <strong>Prepare Docker and enroll this workstation</strong>
          <p>The wizard checks Docker and downloads the Midnight image. Follow its Docker installation help if needed. When the wizard completes, return here, allow local access if prompted, and select <strong>Set up this device</strong>.</p>
        </li>
    </ol>;

  return <section id={id} aria-label="CyberShield Companion installation" className={compact ? 'companion-download is-compact' : 'companion-download'}>
    <div>
      <label htmlFor={selectId}>{compact ? 'Workstation' : 'Operating system and processor'}</label>
      <select id={selectId} value={platform ?? ''} onChange={(event) => {
        const value = event.target.value;
        setPlatform(isCompanionPlatform(value) ? value : null);
      }}>
        <option value="">Choose your workstation</option>
        {Object.entries(companionPlatforms).map(([value, label]) => (
          <option key={value} value={value}>{label}</option>
        ))}
      </select>
    </div>

    {!compact && macHelp}
    {error && <ErrorNotice text={error} />}
    {!data && !error && <p role="status">Checking available installers…</p>}
    {platform && data && !download && <p role="status">{compact ? 'No installer is available for this workstation.' : 'A ' + companionPlatforms[platform] + ' installer is not available from this CyberShield deployment.'}</p>}
    {platform && download && <a className="primary-button" href={download}>
      Download {companionPlatforms[platform]} installer
    </a>}

    {compact && download && (windowsSetup || siteSetup) && <div className="installer-links">
      {windowsSetup && <a href={windowsSetup}>Open Companion for this site</a>}
      {siteSetup && <a href={siteSetup} download="CyberShield-site.cybershield">Download site configuration</a>}
    </div>}
    {compact ? (guide || macHelp) && <details className="setup-help">
      <summary>Installation help</summary>
      {macHelp}
      {guide}
    </details> : guide}
  </section>;
}
