'use client';
import { ArrowRight, Building2, LockKeyhole } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import type { Account, Role } from '../lib/contracts';
import { message, post } from '../lib/api';
import { LogoMark, Brand, ErrorNotice } from './ui';

export function SignInScreen({ invitation, onSignedIn, onDemo }: {
  invitation?: string; onSignedIn: (account: Account) => void; onDemo: (role: Role) => Promise<void>;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      onSignedIn(await post<Account>('auth/login', { username: form.get('username'), password: form.get('password'), invitation }));
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }
  return <div className="auth-layout"><aside className="auth-banner"><Brand /><div><span className="hero-label"><span /> Consortium intelligence</span><h1>Shared intelligence.<br />Private by design.</h1><p>Investigate emerging campaigns and share defensive indicators with the consortium.</p></div><LogoMark size={310} className="auth-watermark" /></aside>
    <main className="auth-main"><form className="auth-card" onSubmit={login}><span className="stat-icon teal"><LockKeyhole size={22} /></span>
      <h2>{invitation ? 'Activate your account' : 'Sign in to CyberShield'}</h2>
      <p>{invitation ? 'Enter the username and initial password from your invitation.' : 'Enter the credentials provided by your administrator.'}</p>
      {error && <ErrorNotice text={error} />}
      <label>Username<input name="username" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <button className="primary-button" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <ArrowRight size={16} /></button>
      {!invitation && <Link href="/join">Request analyst access</Link>}
      {!invitation && <div className="demo-buttons"><span>Explore with sample data</span>
        <button type="button" className="secondary-button" onClick={() => void onDemo('analyst').catch((cause) => setError(message(cause)))}><Building2 size={16} /> Analyst demo</button>
        <button type="button" className="secondary-button" onClick={() => void onDemo('admin').catch((cause) => setError(message(cause)))}><LogoMark size={16} /> Admin demo</button></div>}
    </form></main></div>;
}

export function FirstPassword({ onSaved }: { onSaved: (account: Account) => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get('password') !== form.get('confirm')) return setError('The passwords do not match.');
    setBusy(true);
    setError('');
    try {
      onSaved(await post<Account>('auth/change-password', { password: form.get('password') }));
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }
  return <main className="center-screen"><form className="panel auth-card" onSubmit={submit}><Brand /><h1>Change your initial password</h1>
    <p>Set a password of at least 12 characters to open the workspace.</p>{error && <ErrorNotice text={error} />}
    <label>New password<input name="password" type="password" minLength={12} maxLength={128} autoComplete="new-password" required /></label>
    <label>Confirm password<input name="confirm" type="password" minLength={12} maxLength={128} autoComplete="new-password" required /></label>
    <button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save password'} <ArrowRight size={16} /></button></form></main>;
}
