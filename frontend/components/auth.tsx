'use client';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import type { Account } from '../lib/contracts';
import { message, post } from '../lib/api';
import { ErrorNotice } from './ui';
import { AccountLayout } from './account-layout';

export function SignInScreen({ invitation, onSignedIn }: {
  invitation?: string; onSignedIn: (account: Account) => void;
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
  return <AccountLayout
    title={invitation ? 'Activate your account' : 'Sign in to CyberShield'}
    description={invitation ? 'Use the username and initial password from your invitation.' : 'Use the credentials provided by your administrator.'}
  >
    <form className="auth-form" onSubmit={login}>
      {error && <ErrorNotice text={error} />}
      <label>Username<input name="username" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <button className="primary-button auth-submit sign-in-submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <ArrowRight size={16} aria-hidden="true" /></button>
    </form>
    {!invitation && <p className="auth-alternative">New to CyberShield? <Link href="/join">Join with your organization</Link></p>}
  </AccountLayout>;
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
  return <AccountLayout
    title="Change your initial password"
    description="Set a password of at least 12 characters to open the workspace."
  >
    <form className="auth-form" onSubmit={submit}>
      {error && <ErrorNotice text={error} />}
      <label>New password<input name="password" type="password" minLength={12} maxLength={128} autoComplete="new-password" required /></label>
      <label>Confirm password<input name="confirm" type="password" minLength={12} maxLength={128} autoComplete="new-password" required /></label>
      <button className="primary-button auth-submit" disabled={busy}>{busy ? 'Saving…' : 'Save password'} <ArrowRight size={16} /></button>
    </form>
  </AccountLayout>;
}
