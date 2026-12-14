'use client';

import Image from 'next/image';
import Link from 'next/link';
import { LayoutDashboard, LogOut, UserRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AccountMenu } from '../../components/account-menu';
import { api, message, post } from '../../lib/api';
import type { Account } from '../../lib/contracts';
import { animateEvidence } from './motion';

export function Landing() {
  const landing = useRef<HTMLDivElement>(null);
  const [account, setAccount] = useState<Account | null>();
  const [showAccount, setShowAccount] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const action = account ? { href: '/workspace', label: 'Back to workspace' }
    : { href: '/join', label: 'Join with your organization' };

  useEffect(() => {
    const { hash, search } = window.location;
    const fragment = hash.slice(1);
    if (new URLSearchParams(fragment).has('invite') || new URLSearchParams(search).has('invite')) {
      window.location.replace('/sign-in' + search + hash);
      return;
    }
    const legacyView = /^(?:dashboard|warnings|log|tracking|profile|indicators|submissions|activity|users|register)$/;
    const legacyDetail = /^(?:warning|campaign|receipt|submission)\/[^/?#]+$/;
    if (legacyView.test(fragment) || legacyDetail.test(fragment)) {
      window.location.replace('/workspace' + search + hash);
      return;
    }
    const controller = new AbortController();
    void api<Account>('account/me', { signal: controller.signal }).then(
      (current) => { if (!controller.signal.aborted) setAccount(current); },
      () => { if (!controller.signal.aborted) setAccount(null); },
    );
    const stopAnimation = landing.current && animateEvidence(landing.current);
    return () => {
      controller.abort();
      stopAnimation?.();
    };
  }, []);

  async function signOut() {
    setSigningOut(true);
    setSignOutError('');
    try {
      await post('auth/logout', {});
      setAccount(null);
      setShowAccount(false);
    } catch (cause) {
      setSignOutError(message(cause));
    } finally {
      setSigningOut(false);
    }
  }

  return <div className="landing" id="top" ref={landing}>
    <header className="site-header">
      <nav className="top-bar frame" aria-label="Main navigation">
        <a className="landing-brand" href="#top">
          <Image src="/cybersecurity-logo.svg" alt="" width={35} height={35} unoptimized />
          CyberShield
        </a>
        {account ? <AccountMenu account={account} expanded={showAccount} onToggle={() => setShowAccount(!showAccount)}>
          <Link href="/workspace"><LayoutDashboard size={16} aria-hidden="true" />Workspace</Link>
          <Link href="/workspace#profile"><UserRound size={16} aria-hidden="true" />Profile</Link>
          <button type="button" disabled={signingOut} onClick={() => void signOut()}><LogOut size={16} aria-hidden="true" />Sign out</button>
          {signOutError && <p role="alert">{signOutError}</p>}
        </AccountMenu> : account === null && <Link className="public-sign-in" href="/sign-in">Sign in</Link>}
      </nav>
    </header>

    <main className="journey">
      <div className="stage" aria-hidden="true">
        <div className="tabletop">
          <Image className="sleeve" src="/theme/sleeve.webp" alt="" width={1000} height={698} unoptimized />
          <article className="sheet report">
            <span className="sheet-kicker">Team A’s report</span>
            <strong>We found a fake payroll page</strong>
            <p>It asks employees for their work passwords.</p>
            <span className="stamp">Shared privately</span>
          </article>
          <article className="sheet domain">
            <span className="sheet-kicker">Team B’s report</span>
            <strong>Staff got a payroll email</strong>
            <p>It asks them to sign in to view their payslip.</p>
          </article>
          <article className="sheet file">
            <span className="sheet-kicker">What connects them</span>
            <strong>Same sign-in page</strong>
            <p>The email opens the fake page Team A found.</p>
          </article>
          <article className="sheet warning">
            <span className="sheet-kicker">Warning for members</span>
            <strong>Fake payroll email</strong>
            <dl>
              <dt>Risk</dt><dd>The link leads to a page that can steal work passwords.</dd>
              <dt>Next step</dt><dd>Find the email and check who clicked.</dd>
            </dl>
            <span className="delivered">✓ Sent to approved member teams</span>
          </article>
        </div>
      </div>

      <div className="chapters frame">
        <section className="chapter intro" aria-labelledby="intro-title">
          <div className="copy">
            <h1 id="intro-title"><q>Share privately.<br />Warn together.</q></h1>
            <p>CyberShield helps security teams connect threats across organizations and share warnings their peers can act on.</p>
            <Link className="join-action" href={action.href}>{action.label}</Link>
          </div>
          <a className="scroll-cue" href="#report"><span aria-hidden="true">↓</span> Follow the investigation</a>
        </section>

        <section className="chapter" id="report" aria-labelledby="report-title">
          <div className="copy">
            <span className="chapter-number" aria-hidden="true">01 / 03</span>
            <h2 id="report-title">Two teams see different clues.</h2>
            <p>One team finds a fake payroll page. Another sees an email asking staff to sign in for their payslip. Each shares a clue while keeping its internal report private.</p>
          </div>
        </section>

        <section className="chapter" id="evidence" aria-labelledby="evidence-title">
          <div className="copy">
            <span className="chapter-number" aria-hidden="true">02 / 03</span>
            <h2 id="evidence-title">The reports reveal a pattern.</h2>
            <p>CyberShield links the email to the fake page. Together, the reports show how someone is trying to collect employees’ passwords.</p>
          </div>
        </section>

        <section className="chapter" id="warning" aria-labelledby="warning-title">
          <div className="copy">
            <span className="chapter-number" aria-hidden="true">03 / 03</span>
            <h2 id="warning-title">Now the members see the connection.</h2>
            <p>Other teams get a warning they can act on. They can look for the email, see who clicked, and help protect affected accounts.</p>
          </div>
        </section>
      </div>
    </main>

    <footer className="site-footer frame">
      <a href="#top">Back to top ↑</a>
      <Link href={action.href}>{action.label}</Link>
    </footer>
  </div>;
}
