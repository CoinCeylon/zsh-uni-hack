'use client';

import { Activity, ArrowUpRight, Bell, ChevronDown, Database, FileClock, LayoutDashboard, LogOut, Menu, Plus, Radio, UserRound, UserRoundPlus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, message, post } from '../lib/api';
import type { Account, Warning, WorkspaceSummary } from '../lib/contracts';
import { FirstPassword, SignInScreen } from './auth';
import { AdminOnboarding } from './onboarding';
import { Dashboard } from './dashboard';
import { CompanionConnection, CompanionWizard, useCompanionSetup } from './companion-onboarding';
import { readTracking, saveTracking, type Tracking } from '../lib/submission-tracking';
import { LogEvent, ProfileForm } from './forms';
import { ActivityView, CampaignDetail, IndicatorsView, ReceiptDetail, SubmissionDetail, SubmissionMonitor, WarningDetail, WarningsView, useResource } from './resources';
import { Badge, Brand, ErrorNotice, Loading, TextAction, dateTime } from './ui';

const navigation = [
  { view: 'dashboard', title: 'Overview', icon: LayoutDashboard },
  { view: 'warnings', title: 'Warnings', icon: Bell },
  { view: 'log', title: 'Log event', icon: Plus },
  { view: 'tracking', title: 'My submissions', icon: FileClock },
];
const adminNavigation = [
  { view: 'indicators', title: 'Indicators', icon: Database },
  { view: 'submissions', title: 'Submission monitor', icon: Radio },
  { view: 'activity', title: 'Activity log', icon: Activity },
  { view: 'users', title: 'Consortium access', icon: UserRoundPlus },
];
const demoOrgs = ['Bank A', 'Telco B', 'Hospital C'] as const;
type DemoOrg = typeof demoOrgs[number];

// Read storage lazily so browser privacy settings can fall back to in-memory receipts.
const browserTracking = (demo: boolean) => {
  const storage = demo ? 'sessionStorage' : 'localStorage';
  return {
    getItem: (key: string) => window[storage].getItem(key),
    setItem: (key: string, value: string) => window[storage].setItem(key, value),
  };
};

function useNotifications(account: Account, expired: () => void) {
  const [notifications, setNotifications] = useState<Warning[]>([]);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    let known: Set<string> | undefined;
    async function refresh() {
      try {
        const warnings = await api<Warning[]>('warnings', { signal: controller.signal });
        if (!active) return;
        const previous = known;
        if (previous && account.role === 'analyst') {
          const arrived = warnings.filter((warning) => !previous.has(warning.id));
          if (arrived.length) setNotifications((current) => [...arrived, ...current].slice(0, 25));
        }
        known = new Set([...(known ?? []), ...warnings.map((warning) => warning.id)]);
      } catch (cause) {
        if (!active) return;
        if (cause instanceof ApiError && cause.status === 401) {
          expired();
          return;
        }
      }
      if (active) timer = setTimeout(refresh, 3000);
    }
    void refresh();
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [account.role, account.username, expired]);
  return notifications;
}

export function Workspace({ signIn = false }: { signIn?: boolean }) {
  const router = useRouter();
  const [account, setAccount] = useState<Account>();
  const [invitation, setInvitation] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    async function initialize() {
      try {
        const invite = new URLSearchParams(window.location.hash.slice(1)).get('invite')
          ?? new URLSearchParams(window.location.search).get('invite') ?? undefined;
        if (invite) history.replaceState(null, '', location.pathname);
        if (invite) setInvitation(invite);
        if (signIn || invite) return;
        try {
          setAccount(await api<Account>('account/me', { signal: controller.signal }));
        } catch (cause) {
          if (!(cause instanceof ApiError) || cause.status !== 401) throw cause;
          try {
            setAccount(await post<Account>('demo', { role: 'analyst' }, { signal: controller.signal }));
          } catch (demoError) {
            if (!(demoError instanceof ApiError) || demoError.status !== 404) throw demoError;
          }
        }
      } catch (cause) {
        if (!controller.signal.aborted) setError(message(cause));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void initialize();
    return () => controller.abort();
  }, [signIn]);

  const expire = useCallback(() => {
    setAccount(undefined);
    router.replace('/sign-in');
  }, [router]);
  function signedIn(user: Account) {
    if (user.firstLogin) {
      if (location.search) history.replaceState(null, '', '/sign-in');
      setAccount(user);
      return;
    }
    setAccount(user);
    if (signIn) router.replace('/workspace');
  }

  async function signOut() {
    await post('auth/logout', {});
    setAccount(undefined);
    router.replace('/sign-in');
  }

  if (loading) return <main className="center-screen"><Loading /></main>;
  if (error) return <main className="center-screen"><ErrorNotice text={error} /><a href="/sign-in" className="primary-button">Open sign-in</a></main>;
  if (!account) return <SignInScreen invitation={invitation} onSignedIn={signedIn} />;
  if (account.firstLogin) return <FirstPassword onSaved={signedIn} />;
  return <Shell key={account.username} account={account} onProfile={setAccount} onSignOut={signOut} onExpired={expire} />;
}

function Overview({ open, admin }: { open: (view: string) => void; admin: boolean }) {
  const { data, error } = useResource<WorkspaceSummary>('workspace', undefined, 3000);
  return <>{error && <ErrorNotice text={error} />}{data ? <Dashboard data={data} open={open} admin={admin} /> : !error && <Loading />}</>;
}

function Shell({ account, onProfile, onSignOut, onExpired }: {
  account: Account; onProfile: (account: Account) => void; onSignOut: () => Promise<void>; onExpired: () => void;
}) {
  const [view, setView] = useState(() => location.hash.slice(1) || 'dashboard');
  const [tracking, setTracking] = useState<Tracking[]>(() =>
    account.role === 'analyst' ? readTracking(browserTracking(Boolean(account.demo)), account.username) : []);
  const [token, setToken] = useState<string>();
  const [org, setOrg] = useState<DemoOrg>('Hospital C');
  const [menu, setMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [unreadBoundary, setUnreadBoundary] = useState<string>();
  const [error, setError] = useState('');
  const admin = account.role === 'admin';
  const companion = useCompanionSetup(!admin && !account.demo ? account.username : undefined, view === 'log');
  const notifications = useNotifications(account, onExpired);
  const firstRead = notifications.findIndex((warning) => warning.id === unreadBoundary);
  const unread = firstRead === -1 ? notifications.length : firstRead;

  useEffect(() => {
    function readHash() {
      setView(location.hash.slice(1) || 'dashboard');
    }
    window.addEventListener('hashchange', readHash);
    return () => window.removeEventListener('hashchange', readHash);
  }, []);

  const open = (next: string) => {
    setMenu(false);
    setShowNotifications(false);
    setShowAccount(false);
    if (next.startsWith('submission/')) setToken(tracking.find((item) => next === 'submission/' + item.id)?.trackingToken);
    else if (!/^(campaign|receipt)\//.test(next)) setToken(undefined);
    setView(next);
    const hash = next === 'dashboard' ? '' : '#' + next;
    if (location.hash !== hash) history.pushState(null, '', location.pathname + location.search + hash);
    window.scrollTo(0, 0);
  };

  function accepted(result: Tracking) {
    const next = saveTracking(browserTracking(Boolean(account.demo)), account.username, result, tracking);
    setTracking(next);
    open('submission/' + result.id);
    setToken(result.trackingToken);
  }

  const [section, id] = view.split('/');
  const selectedToken = section === 'submission' ? tracking.find((item) => item.id === id)?.trackingToken ?? token : token;
  const current = [...navigation, ...adminNavigation].find((item) => item.view === section);
  const pageLabel = current?.title ?? ({ profile: 'Profile', warning: 'Warning detail', campaign: 'Campaign investigation', submission: 'Submission status', receipt: 'Receipt' }[section] || 'Overview');
  const initials = account.displayName.split(/\s+/).slice(0, 2).map((name) => name[0]).join('').toUpperCase();

  function content() {
    if (section === 'warnings') return <WarningsView open={open} admin={admin} />;
    if (section === 'warning' && id) return <WarningDetail id={id} open={open} />;
    if (section === 'campaign' && id) return <CampaignDetail id={id} open={open} token={token} />;
    if (section === 'receipt' && id) return <ReceiptDetail id={id} open={open} token={token} />;
    if (section === 'submission' && id) return <SubmissionDetail id={id} token={selectedToken} open={open} admin={admin} />;
    if (!admin && section === 'log') return <LogEvent demoOrg={account.demo ? org : undefined} onAccepted={accepted}
      companionStatus={companion.enrollment && <CompanionConnection enrollment={companion.enrollment}
        paused={companion.isOpen} onSetup={companion.open} />} />;
    if (section === 'profile') return <ProfileForm account={account} onSaved={onProfile} />;
    if (!admin && section === 'tracking') return <TrackedSubmissions tracking={tracking} open={open} />;
    if (admin && section === 'indicators') return <IndicatorsView open={open} />;
    if (admin && section === 'submissions') return <SubmissionMonitor open={open} />;
    if (admin && section === 'activity') return <ActivityView open={open} />;
    if (admin && (section === 'users' || section === 'register')) return <AdminOnboarding />;
    if (section !== 'dashboard') return <ErrorNotice text="This page is unavailable in your workspace." />;
    return <Overview open={open} admin={admin} />;
  }

  const renderNav = (items: typeof navigation) => items.map(({ view, title, icon: Icon }) =>
    <button className={section === view ? 'nav-item active' : 'nav-item'} aria-current={section === view ? 'page' : undefined}
      type="button" key={view} onClick={() => open(view)}><Icon size={18} /><span>{title}</span>{section === view && <i />}</button>);

  return <div className="workspace" data-role={account.role}>
    <a className="skip-link" href="#main-content" onClick={(event) => { event.preventDefault(); document.getElementById('main-content')?.focus(); }}>Skip to content</a>
    <aside className={menu ? 'sidebar is-open' : 'sidebar'}>
      <Brand />

      <nav aria-label="Workspace">
        <div className="nav-label">{admin ? 'Threat intelligence' : account.sector}</div>
        {renderNav(admin ? [...navigation.slice(0, 2), ...adminNavigation.slice(0, 1)] : navigation)}
        {admin && <><div className="nav-label">Operations</div>{renderNav(adminNavigation.slice(1))}</>}
      </nav>
      <div className="sidebar-bottom">
        {account.demo && !admin && <label className="demo-select">Demo organization<select value={org} onChange={(event) => setOrg(event.target.value as DemoOrg)}>{demoOrgs.map((name) => <option key={name}>{name}</option>)}</select></label>}
        {companion.enrollment && <button type="button" className="auth-landing-link" onClick={companion.open}>Companion setup</button>}
        <Link className="auth-landing-link" href="/">About CyberShield</Link>
      </div>
    </aside>
    {companion.enrollment && companion.isOpen &&
      <CompanionWizard enrolled={companion.enrollment.status === 'enrolled'} onClose={companion.close} />}
    {menu && <button className="mobile-overlay" aria-label="Close navigation" onClick={() => setMenu(false)} />}
    <div className="main-shell">
      <header className="topbar">
        <div className="breadcrumbs"><button className="icon-button mobile-menu" aria-label="Toggle navigation" aria-expanded={menu} onClick={() => setMenu(!menu)}><Menu size={20} /></button>
          <span>{admin ? 'Administration' : 'Analyst workspace'}</span><b>/</b><strong>{pageLabel}</strong></div>
        <div className="top-actions">
          {!admin && <div className="menu-anchor"><button className="icon-button bell-button" aria-label="Notifications" aria-expanded={showNotifications} onClick={() => {
            setShowAccount(false); setShowNotifications(!showNotifications);
            if (!showNotifications && notifications.length) setUnreadBoundary(notifications[0].id);
          }}><Bell size={19} />{unread > 0 && <i />}</button>
            {showNotifications && <div className="dropdown notification-list"><h3>Notifications</h3>
              {notifications.length ? notifications.map((warning) => <button key={warning.id} onClick={() => open('warning/' + warning.id)}><span>{warning.title}<small>{dateTime(warning.issuedAt)}</small></span><Badge value={warning.severity} /></button>)
                : <p>No new warnings in this session.</p>}</div>}</div>}
          <div className="menu-anchor"><button className="account-button" aria-label="Account menu" aria-expanded={showAccount} onClick={() => { setShowNotifications(false); setShowAccount(!showAccount); }}>
            <span className="avatar">{initials}</span><span className="account-name">{account.displayName}<small>{admin ? 'Administrator' : 'Company analyst'}</small></span><ChevronDown size={15} /></button>
            {showAccount && <div className="dropdown account-dropdown"><button onClick={() => open('profile')}><UserRound size={16} />Profile</button>
              <button onClick={() => void onSignOut().catch((cause) => setError(message(cause)))}><LogOut size={16} />Sign out</button></div>}</div>
        </div>
      </header>
      {!!unread && <span className="sr-only" aria-live="polite">{unread} new warning notifications</span>}
      <main id="main-content" tabIndex={-1} className="main-content">
        {error && <ErrorNotice text={error} />}
        <div className="workspace-view" key={view}>{content()}</div>
      </main>
    </div>
  </div>;
}


function TrackedSubmissions({ tracking, open }: { tracking: Tracking[]; open: (view: string) => void }) {
  return <>
    <header className="page-header workspace-heading">
      <div><h1>My submissions</h1><p>Anonymous tracking links saved in this browser.</p></div>
      {tracking.length > 0 && <button type="button" className="secondary-button" onClick={() => open('log')}><Plus size={17} /> Log event</button>}
    </header>
    {tracking.length ? <section className="submission-register" aria-label="Saved tracking links">
      <div className="warning-inbox-heading"><h2>Saved tracking links</h2><p>{tracking.length} saved</p></div>
      <ul>{tracking.map((entry) => <li key={entry.id}>
        <button type="button" className="warning-record" onClick={() => open('submission/' + entry.id)}>
          <span className="warning-record-title"><code>{entry.id}</code></span><span>Track submission</span><ArrowUpRight size={16} aria-hidden="true" />
        </button>
      </li>)}</ul>
    </section> :
      <section className="workspace-empty" aria-labelledby="submission-empty-title">
        <h2 id="submission-empty-title">No submissions yet</h2>
        <p>After you send an indicator, its tracking link appears here.</p>
        <TextAction onClick={() => open('log')}>Log your first event</TextAction>
      </section>}
  </>;
}
