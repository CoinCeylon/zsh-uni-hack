'use client';
import { ArrowRight, ClipboardCopy, Fingerprint, Mail, Send, UserRound } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, ApiError, message, mockProof, post } from '../lib/api';
import { categories, indicatorTypes, sectors, type Account } from '../lib/contracts';
import { detectionTimestamp, localDateTime } from '../lib/detection-time.mjs';
import { ErrorNotice, Panel, label } from './ui';

export type Tracking = { id: string; trackingToken: string };
type DemoOrg = 'Bank A' | 'Telco B' | 'Hospital C';
const examples: Record<DemoOrg, string> = {
  'Bank A': 'bank-account-verify[.]example',
  'Telco B': 'telecom-account-verify[.]example',
  'Hospital C': 'hospital-login-verify[.]example',
};

export function LogEvent({ demoOrg, onAccepted }: { demoOrg?: DemoOrg; onAccepted: (result: Tracking) => void }) {
  const [sample, setSample] = useState('');
  const [detection, setDetection] = useState({ date: '', time: '' });
  const [issues, setIssues] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
      let proof = mockProof();
      if (demoOrg) {
        try {
          const generated = await post<{ proof: string }>('demo/proof', {
            org: demoOrg,
            type,
            value,
            category,
          }, { credentials: 'omit', referrerPolicy: 'no-referrer' });
          proof = generated.proof;
        } catch (proofError) {
          if (!(proofError instanceof ApiError) || proofError.status !== 404) {
            throw proofError;
          }
        }
      }
      const result = await post<Tracking>('threats/submit', {
        type, value, category, detectedAt, sector,
        techniques: techniques.length ? techniques : undefined,
        proof,
      }, { credentials: 'omit', referrerPolicy: 'no-referrer' });
      onAccepted(result);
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
          <div className="form-actions"><button className="primary-button" disabled={busy}><Send size={16} />{busy ? 'Submitting…' : 'Submit indicator'}</button>
          {demoOrg && <button type="button" className="secondary-button" onClick={() => setSample(examples[demoOrg])}>Use demo indicator</button>}</div>
        </form>
      </Panel>
      <Panel title="Submission privacy" action={<span className="stat-icon teal"><Fingerprint size={20} /></span>}>
        <div className="panel-copy"><p>Use a public, defanged observable. Leave out internal addresses and customer or employee details.</p><p>The intake request uses a proof independently of your account. The service controls verification and what other users can see.</p><p className="small-muted">This workspace uses simulated proof and transaction outcomes.</p></div>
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

type Invitation = { invitation: string; initialPassword: string; username: string; email: string };
export function RegisterUser() {
  const [invitation, setInvitation] = useState<Invitation>();
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    setInvitation(undefined);
    setCopied(false);
    try {
      const result = await post<Invitation>('auth/register', Object.fromEntries(form.entries()));
      setInvitation(result);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }
  const link = invitation ? '/sign-in?invite=' + encodeURIComponent(invitation.invitation) : undefined;
  async function copy() {
    if (!invitation || !link) return;
    try {
      await navigator.clipboard.writeText([
        'To: ' + invitation.email,
        'First login: ' + new URL(link, location.origin).href,
        'Username: ' + invitation.username,
        'Initial password: ' + invitation.initialPassword,
      ].join('\n'));
      setCopied(true);
    } catch (cause) {
      setError(message(cause));
    }
  }
  return <>
    <header className="page-header"><div><h1>Register user</h1><p>Create an account and prepare its first-login invitation.</p></div></header>
    <div className="form-layout">
      <Panel title="New consortium account">
        <form className="standard-form" onSubmit={create}>
          {error && <ErrorNotice text={error} />}
          <label>Display name<input name="displayName" required maxLength={100} /></label>
          <label>Username<input name="username" required minLength={3} maxLength={40} pattern="[a-zA-Z0-9._\-]+" /></label>
          <label>Email<input name="email" type="email" required /></label>
          <div className="field-grid">
            <label>Role<select name="role"><option value="analyst">Company analyst</option><option value="admin">Administrator</option></select></label>
            <label>Company sector<select name="sector">{sectors.map((sector) => <option key={sector}>{sector}</option>)}</select></label>
          </div>
          <div><button className="primary-button" disabled={busy}><Mail size={16} />{busy ? 'Preparing…' : 'Create invitation'}</button></div>
        </form>
      </Panel>
      <Panel title="Invitation email" description="Mock outbox">
        {invitation && link ? <div className="standard-form">
          <dl className="details"><dt>To</dt><dd>{invitation.email}</dd><dt>Username</dt><dd>{invitation.username}</dd><dt>Initial password</dt><dd><code>{invitation.initialPassword}</code></dd></dl>
          <div className="form-actions"><a className="secondary-button" href={link} target="_blank" rel="noopener noreferrer">Open first login <ArrowRight size={15} /></a>
            <button className="secondary-button" onClick={() => void copy()}><ClipboardCopy size={15} />{copied ? 'Copied' : 'Copy email'}</button></div>
          <p className="small-muted">Opening the link signs in within this browser and can replace your current session.</p>
        </div> : <p className="panel-copy small-muted">Create an account to preview the email. The mock service does not send mail.</p>}
      </Panel>
    </div>
  </>;
}
