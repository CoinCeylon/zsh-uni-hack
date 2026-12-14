'use client';

import { Download } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { message } from '../lib/api';
import { checkLocalDevice, enrolledDeviceIssue, enrollMemberDevice, type EnrollmentStatus, type LocalDeviceStatus } from '../lib/member-proof';
import { CompanionDownload } from './companion-download';
import { useResource } from './resources';
import { ErrorNotice } from './ui';

export function DeviceSetup({ disabled = false, offerDownload = true, onReady }: {
  disabled?: boolean;
  offerDownload?: boolean;
  onReady?: () => void;
}) {
  const { data, error } = useResource<EnrollmentStatus>('account/midnight-enrollment', undefined, 5000);
  const [enrolled, setEnrolled] = useState<string>();
  const [local, setLocal] = useState<LocalDeviceStatus>();
  const [connectionError, setConnectionError] = useState('');
  const [checkAttempt, setCheckAttempt] = useState(0);
  const [settingUp, setSettingUp] = useState(false);
  const [setupNotice, setSetupNotice] = useState('');
  const [showDownload, setShowDownload] = useState(false);
  const downloadsId = useId();

  const status = data?.status;
  useEffect(() => {
    if (!status || status === 'unavailable') return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const result = await checkLocalDevice(controller.signal);
        if (!controller.signal.aborted) {
          setLocal(result);
          setConnectionError('');
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setLocal(undefined);
          setConnectionError(message(cause));
        }
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 5000);
      }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [status, enrolled, checkAttempt]);

  async function setupDevice() {
    if (enrolled || status !== 'available' || !local || settingUp) return;
    setSettingUp(true);
    setSetupNotice('');
    try {
      setEnrolled(await enrollMemberDevice());
    } catch (cause) {
      setSetupNotice(message(cause));
    } finally {
      setSettingUp(false);
    }
  }

  const commitment = enrolled ?? (data?.status === 'enrolled' ? data.commitment : undefined);
  const accountEnrolled = Boolean(enrolled || status === 'enrolled');
  const deviceIssue = commitment && local ? enrolledDeviceIssue(commitment, local) : undefined;
  const ready = Boolean(commitment && local && !deviceIssue && !error);
  useEffect(() => {
    if (ready) onReady?.();
  }, [onReady, ready]);

  if (error) return <ErrorNotice text={error} />;
  return <>
    {status === 'unavailable' && <p role="status">Device enrollment is unavailable for this session. Sign in with an approved analyst account on a CyberShield deployment with live Midnight enrollment.</p>}
    {!status && <p role="status">Checking device enrollment…</p>}
    {commitment && <p role="status">{local
      ? deviceIssue ?? 'This device is enrolled and the companion is ready.'
      : 'A device is enrolled for this account. Start CyberShield Companion on the enrolled workstation to submit.'}</p>}
    {local && status === 'available' && !accountEnrolled && <p role="status">Companion is running.</p>}
    <div className="form-actions">
      {status === 'available' && !accountEnrolled && (offerDownload || local) && <button type="button" className={offerDownload ? 'secondary-button' : 'primary-button'} disabled={disabled || settingUp || !local}
        onClick={() => void setupDevice()}>
        {settingUp ? 'Enrolling…' : 'Set up this device'}
      </button>}
      {offerDownload && <button type="button" className="secondary-button" aria-expanded={showDownload} aria-controls={downloadsId}
        onClick={() => setShowDownload((open) => !open)}>
        <Download size={16} aria-hidden="true" /> Download CyberShield Companion
      </button>}
    </div>
    {offerDownload && showDownload && <CompanionDownload id={downloadsId} />}
    {status && status !== 'unavailable' && !local && (connectionError ? <>
      {offerDownload ? <ErrorNotice text={connectionError} /> : <>
        <p role="status">Open Companion and allow local access if your browser asks.</p>
        <details className="setup-help"><summary>Connection details</summary><p>{connectionError}</p></details>
      </>}
      <button type="button" className="secondary-button" onClick={() => {
        setConnectionError('');
        setCheckAttempt((attempt) => attempt + 1);
      }}>Check companion again</button>
    </> : <p role="status">Checking CyberShield Companion…</p>)}
    {setupNotice && <ErrorNotice text={setupNotice} />}
  </>;
}
