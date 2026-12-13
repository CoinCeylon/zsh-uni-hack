'use client';
import { Download, Fingerprint, Send, UserRound } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { api, ApiError, message, mockProof, post } from '../lib/api';
import { categories, indicatorTypes, sectors, type Account } from '../lib/contracts';
import { detectionTimestamp, localDateTime } from '../lib/detection-time.mjs';
import { checkLocalDevice, enrolledDeviceIssue, enrollMemberDevice, requestMemberProof, type EnrollmentStatus, type LocalDeviceStatus } from '../lib/member-proof';
import type { Tracking } from '../lib/submission-tracking';
import { CompanionDownload } from './companion-download';
import { useResource } from './resources';
import { ErrorNotice, Panel, label } from './ui';

type DemoOrg = 'Bank A' | 'Telco B' | 'Hospital C';
const anonymous = { credentials: 'omit', referrerPolicy: 'no-referrer' } as const;
type PendingSubmission = { key: string; payload: object };
const examples: Record<DemoOrg, string> = {
  'Bank A': 'bank-account-verify[.]example',
  'Telco B': 'telecom-account-verify[.]example',
  'Hospital C': 'hospital-login-verify[.]example',
};

function DeviceSetup({ disabled }: { disabled: boolean }) {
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
  if (error) return <ErrorNotice text={error} />;
  return <>
    {status === 'unavailable' && <p role="status">Device enrollment is unavailable for this session. Sign in with an approved analyst account on a CyberShield deployment with live Midnight enrollment.</p>}
    {!status && <p role="status">Checking device enrollment…</p>}
    {commitment && <p role="status">{local
      ? enrolledDeviceIssue(commitment, local) ?? 'This device is enrolled and the companion is ready.'
      : 'A device is enrolled for this account. Start CyberShield Companion on the enrolled workstation to submit.'}</p>}
    <div className="form-actions">
      {status === 'available' && !accountEnrolled && <button type="button" className="secondary-button" disabled={disabled || settingUp || !local}
        onClick={() => void setupDevice()}>
        {settingUp ? 'Enrolling…' : 'Set up this device'}
      </button>}
      <button type="button" className="secondary-button" aria-expanded={showDownload} aria-controls={downloadsId}
        onClick={() => setShowDownload((open) => !open)}>
        <Download size={16} aria-hidden="true" /> Download CyberShield Companion
      </button>
    </div>
    {showDownload && <CompanionDownload id={downloadsId} />}
    {status && status !== 'unavailable' && !local && (connectionError ? <>
      <ErrorNotice text={connectionError} />
      <button type="button" className="secondary-button" onClick={() => {
        setConnectionError('');
        setCheckAttempt((attempt) => attempt + 1);
      }}>Check companion again</button>
    </> : <p role="status">Checking CyberShield Companion…</p>)}
    {setupNotice && <ErrorNotice text={setupNotice} />}
  </>;
}

export function LogEvent({ demoOrg, onAccepted }: { demoOrg?: DemoOrg; onAccepted: (result: Tracking) => void }) {
  const [sample, setSample] = useState('');
  const [detection, setDetection] = useState({ date: '', time: '' });
  const [issues, setIssues] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingSubmission>();

  async function send(attempt: PendingSubmission) {
    try {
      const result = await post<Tracking>('threats/submit', attempt.payload, {
        ...anonymous, headers: { 'Idempotency-Key': attempt.key }, signal: AbortSignal.timeout(15_000),
      });
      setPending(undefined);
      onAccepted(result);
    } catch (cause) {
      const uncertain = !(cause instanceof ApiError) || cause.status >= 500 || [408, 429].includes(cause.status);
      setPending(uncertain ? attempt : undefined);
      setError(uncertain ? message(cause) + ' Retry the same submission to check whether it was received.' : message(cause));
    }
  }

  async function retry() {
    if (!pending) return;
    setBusy(true);
    setError('');
    try {
      await send(pending);
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || pending) return;
    const form = new FormData(event.currentTarget);
    const fields = ['type', 'value', 'category', 'detectionDate', 'detectionTime'];
    const missing = fields.filter((field) => !String(form.get(field) ?? '').trim());
    setIssues(missing);
    setError('');
    if (missing.length) return;
    const type = String(form.get('type'));
    const value = String(form.get('value')).trim();
    const category = String(form.get('category'));
    const detectedAt = detectionTimestamp(detection.date, detection.time);
    if (!detectedAt) return setError('Enter a valid local detection date and time.');
    const sector = form.get('sector') || undefined;
    const techniques = String(form.get('techniques') || '').trim().split(/[\s,]+/).filter(Boolean);
    setBusy(true);
    try {
      const health = await api<{ mode: string; dependencies?: { midnight: { mode: string; network?: string; merkleRoot?: string; contractAddress?: string } } }>('health', { credentials: 'omit' });
      const midnight = health.dependencies?.midnight;
      let proof: string;
      if (midnight?.mode === 'live' && !demoOrg) {
        proof = await requestMemberProof({
          type, value, category, contractAddress: midnight.contractAddress,
          ...(midnight.network === 'preview' ? {
            preview: { detectedAt, sector: typeof sector === 'string' ? sector : undefined, techniques },
          } : {}),
        });
      } else if (demoOrg) {
        try {
          const generated = await post<{ proof: string }>('demo/proof', {
            org: demoOrg,
            type,
            value,
            category,
          }, { credentials: 'omit', referrerPolicy: 'no-referrer' });
          proof = generated.proof;
        } catch (proofError) {
          if (!(proofError instanceof ApiError) || proofError.status !== 404 || midnight?.mode === 'live') throw proofError;
          proof = mockProof();
        }
      } else if (midnight?.mode === 'mock' || health.mode === 'mock') {
        proof = mockProof();
      } else {
        throw new Error('The backend did not report an available Midnight proof mode.');
      }
      await send({ key: crypto.randomUUID(), payload: {
        type, value, category, detectedAt, sector,
        techniques: techniques.length ? techniques : undefined,
        proof,
      } });
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  const invalid = (field: string) => issues.includes(field);
  return <>
    <header className="page-header"><div><h1>Log event</h1><p>Submit a sanitized indicator to the consortium.</p></div></header>
    <div className="form-layout">
      <Panel title="Indicator details" description="Fields marked with * are required.">
        <form className="standard-form" noValidate onSubmit={submit}>
          {error && <ErrorNotice text={error} />}
          {issues.length > 0 && <ErrorNotice text="Complete the highlighted required fields." />}
          <div className="field-grid">
            <label>Indicator type *<select name="type" defaultValue="domain" required aria-invalid={invalid('type')}>{indicatorTypes.map((item) => <option key={item} value={item}>{label(item)}</option>)}</select></label>
            <label>Threat category *<select name="category" defaultValue="phishing" required aria-invalid={invalid('category')}>{categories.map((item) => <option key={item} value={item}>{label(item)}</option>)}</select></label>
          </div>
          <label>Sanitized indicator *<input name="value" placeholder="example[.]test" value={sample} onChange={(event) => setSample(event.target.value)} maxLength={512} required aria-invalid={invalid('value')} /></label>
          <fieldset className="detection-fields" aria-describedby="detection-help">
            <legend>Detected at *</legend>
            <div className="detection-controls">
              <label>Date<input name="detectionDate" type="date" value={detection.date} required aria-invalid={invalid('detectionDate')}
                onChange={(event) => setDetection({ ...detection, date: event.target.value })} /></label>
              <label>Time<input name="detectionTime" type="time" step={1} value={detection.time} required aria-invalid={invalid('detectionTime')}
                onChange={(event) => setDetection({ ...detection, time: event.target.value })} /></label>
              <button type="button" className="secondary-button" onClick={() => {
                setDetection(localDateTime(new Date()));
                setIssues((fields) => fields.filter((field) => field !== 'detectionDate' && field !== 'detectionTime'));
                setError('');
              }}>Now</button>
            </div>
            <p id="detection-help" className="small-muted">Type directly in the Time field or use its picker. Times are local.</p>
          </fieldset>
          <label>Target sector<select name="sector" defaultValue={demoOrg ? 'Healthcare' : ''}><option value="">No sector specified</option>{sectors.map((sector) => <option key={sector}>{sector}</option>)}</select></label>
          <label>MITRE ATT&CK techniques<input name="techniques" placeholder="T1566, T1078" /></label>
          <div className="form-actions"><button className="primary-button" disabled={busy || Boolean(pending)}><Send size={16} />{busy ? 'Submitting…' : 'Submit indicator'}</button>
          {pending && <button type="button" className="secondary-button" disabled={busy} onClick={() => void retry()}>Retry original submission</button>}
          {demoOrg && <button type="button" className="secondary-button" onClick={() => setSample(examples[demoOrg])}>Use demo indicator</button>}</div>
        </form>
      </Panel>
      <Panel title="Submission privacy" action={<span className="stat-icon teal"><Fingerprint size={20} /></span>}>
        <div className="panel-copy">
          <p>Use a public, defanged observable. Leave out internal addresses and customer or employee details.</p>
          <p>The intake request uses a proof independently of your account. The service controls verification and what other users can see.</p>
          {demoOrg ? <p role="status">You are using a demo account. Device enrollment requires an approved analyst account.</p> : <>
            <p className="small-muted">In live mode, generate your proof with the Midnight member prover running on your device.</p>
            <DeviceSetup disabled={busy} />
          </>}
        </div>
      </Panel>
    </div>
  </>;
}

export function ProfileForm({ account, onSaved }: { account: Account; onSaved: (value: Account) => void }) {
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setNotice('');
    setError('');
    try {
      onSaved(await api<Account>('account/me', { method: 'PATCH', body: JSON.stringify({ displayName: form.get('displayName'), email: form.get('email') }) }));
      setNotice('Profile saved.');
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }
  return <>
    <header className="page-header"><div><h1>Profile</h1><p>Manage your workspace identity and contact details.</p></div></header>
    <Panel title="Account information" action={<span className="stat-icon teal"><UserRound size={20} /></span>}>
      <form className="standard-form narrow" onSubmit={save}>
        {error && <ErrorNotice text={error} />}{notice && <p role="status" className="success-notice">{notice}</p>}
        <label>Display name<input required name="displayName" defaultValue={account.displayName} maxLength={100} /></label>
        <label>Email<input required name="email" type="email" defaultValue={account.email} /></label>
        <div className="field-grid"><label>Role<input readOnly value={label(account.role)} /></label><label>Company sector<input readOnly value={account.sector} /></label></div>
        <div><button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button></div>
      </form>
    </Panel>
  </>;
}
