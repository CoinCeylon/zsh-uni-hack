'use client';

import { Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { api, message, post } from '../lib/api';
import { sectors } from '../lib/contracts';
import { filterUsers, userStatus, userStatuses } from '../lib/user-search';
import { Badge, Brand, Empty, ErrorNotice, Filter, Panel } from './ui';

type JoinRequest = { id: string; organization: string; username: string; displayName: string; email: string; sector: string };
type Member = { username: string; displayName: string; role: string; sector: string; revokedAt: string | null; enrolled: boolean };
type Invitation = { invitation: string; initialPassword: string; username: string; email: string; delivery?: string };

export function JoinRequestForm() {
  const [busy, setBusy] = useState(false);
  const [received, setReceived] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('join-requests', Object.fromEntries(new FormData(event.currentTarget)), { credentials: 'omit' });
      setReceived(true);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  return <main className="center-screen"><div className="panel auth-card">
    <Brand />
    <h1>Request to join</h1>
    {received ? <p role="status">Your request is pending review. If approved, you’ll receive a first-login invitation.</p> :
      <form className="standard-form" onSubmit={submit}>
        <p>Apply for analyst access with your organization’s details.</p>
        {error && <ErrorNotice text={error} />}
        <label>Organization<input name="organization" required minLength={2} maxLength={120} autoComplete="organization" /></label>
        <label>Display name<input name="displayName" required maxLength={100} autoComplete="name" /></label>
        <label>Username<input name="username" required minLength={3} maxLength={40} pattern="[a-zA-Z0-9._\-]+" autoComplete="username" /></label>
        <label>Work email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Sector<select name="sector">{sectors.map((sector) => <option key={sector}>{sector}</option>)}</select></label>
        <button className="primary-button" disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button>
      </form>}
    <Link href="/sign-in">Back to sign in</Link>
  </div></main>;
}

export function AdminOnboarding() {
  const [requests, setRequests] = useState<JoinRequest[]>();
  const [members, setMembers] = useState<Member[]>();
  const [query, setQuery] = useState('');
  const [sector, setSector] = useState('');
  const [status, setStatus] = useState('');
  const [invitation, setInvitation] = useState<Invitation>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const memberSectors = [...new Set(members?.map((member) => member.sector))].sort();
  const matchingMembers = members && filterUsers(members, query, { sector, status });

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api<JoinRequest[]>('admin/join-requests', { signal: controller.signal }),
      api<Member[]>('admin/users', { signal: controller.signal }),
    ]).then(([pending, accounts]) => {
      setRequests(pending);
      setMembers(accounts);
    }).catch((cause) => {
      if (!controller.signal.aborted) setError(message(cause));
    });
    return () => controller.abort();
  }, []);

  async function approve(id: string) {
    setBusy(true);
    setError('');
    setNotice('');
    setInvitation(undefined);
    try {
      const result = await post<Invitation | { delivery: 'sent' }>('admin/join-requests/' + encodeURIComponent(id) + '/approve', {});
      setRequests((pending) => pending?.filter((item) => item.id !== id));
      if ('invitation' in result) setInvitation(result);
      else setNotice('Invitation sent.');
      const accounts = await api<Member[]>('admin/users');
      setMembers(accounts);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(username: string) {
    if (!window.confirm('Revoke access and Midnight membership for ' + username + '?')) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await post('admin/users/' + encodeURIComponent(username) + '/revoke', {});
      setMembers((accounts) => accounts?.map((member) => member.username === username
        ? { ...member, revokedAt: new Date().toISOString(), enrolled: false } : member));
      setNotice('Access revoked for ' + username + '.');
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function copyInvitation() {
    if (!invitation) return;
    const link = new URL('/sign-in', location.origin);
    link.hash = new URLSearchParams({ invite: invitation.invitation }).toString();
    try {
      await navigator.clipboard.writeText([
        'To: ' + invitation.email,
        'First login: ' + link.href,
        'Username: ' + invitation.username,
        'Initial password: ' + invitation.initialPassword,
      ].join('\n'));
      setNotice('Invitation copied.');
    } catch (cause) {
      setError(message(cause));
    }
  }

  return <>
    <header className="page-header"><div><h1>Consortium access</h1><p>Review analyst requests and manage existing accounts.</p></div></header>
    {error && <ErrorNotice text={error} />}
    {notice && <p className="success-notice" role="status">{notice}</p>}
    <Panel title="Pending join requests">
      {!requests && !error && <p className="panel-copy">Loading requests…</p>}
      {requests?.length === 0 && <Empty text="No requests are waiting for review." />}
      {!!requests?.length && <div className="table-wrap">
        <table aria-label="Pending join requests">
          <thead><tr><th>Organization</th><th>Applicant</th><th>Email</th><th>Sector</th><th>Actions</th></tr></thead>
          <tbody>{requests.map((item) => <tr key={item.id}>
            <td>{item.organization}</td>
            <td><strong>{item.displayName}</strong><br />{item.username}</td>
            <td>{item.email}</td>
            <td>{item.sector}</td>
            <td><button className="secondary-button" disabled={busy} onClick={() => void approve(item.id)}>Approve analyst</button></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {invitation && <div className="panel-copy">
        <p>{invitation.delivery === 'failed' ? 'Email delivery failed. Send the invitation manually.' : 'Email delivery is not configured. Send the invitation manually.'}</p>
        <p>{invitation.email} · {invitation.username} · <code>{invitation.initialPassword}</code></p>
        <div className="form-actions">
          <a className="secondary-button" href={'/sign-in#invite=' + encodeURIComponent(invitation.invitation)} target="_blank" rel="noopener noreferrer">Open first-login link</a>
          <button className="secondary-button" onClick={() => void copyInvitation()}>Copy invitation</button>
        </div>
      </div>}
    </Panel>
    <Panel title="User list">
      <div className="filters">
        <label className="search-field">
          <Search size={16} aria-hidden="true" />
          <input type="search" aria-label="Search users by name or username" placeholder="Search name or username" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <Filter name="Sector" allLabel="All sectors" value={sector} onChange={setSector} options={memberSectors} />
        <Filter name="Status" allLabel="All statuses" value={status} onChange={setStatus} options={userStatuses} />
      </div>
      {!members && !error && <p className="panel-copy">Loading users…</p>}
      {members?.length === 0 && <Empty text="No users found." />}
      {!!members?.length && matchingMembers?.length === 0 && <Empty text="No users match the current filters." />}
      {!!matchingMembers?.length && <div className="table-wrap">
        <table aria-label="Consortium users">
          <thead><tr><th>User</th><th>Role</th><th>Sector</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>{matchingMembers.map((member) => <tr key={member.username}>
            <td><strong>{member.displayName}</strong><br />{member.username}</td>
            <td><Badge value={member.role} /></td>
            <td>{member.sector}</td>
            <td><Badge value={userStatus(member)} /></td>
            <td>{member.role === 'analyst' && !member.revokedAt && <button className="secondary-button" disabled={busy} onClick={() => void revoke(member.username)}>Revoke access</button>}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </Panel>
  </>;
}
