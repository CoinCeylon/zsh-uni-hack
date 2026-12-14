import { ArrowLeft } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Brand } from './ui';

export function AccountLayout({ title, description, children }: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return <div className="auth-layout">
    <header className="auth-header">
      <Link href="/" aria-label="CyberShield home"><Brand /></Link>
      <Link href="/" className="auth-landing-link"><ArrowLeft size={16} aria-hidden="true" />Back to home</Link>
    </header>
    <aside className="auth-art" aria-hidden="true">
      <div className="auth-tray">
        <Image src="/theme/sleeve.webp" alt="" width={1000} height={698} unoptimized />
        <div className="auth-note">Share privately.<br />Warn together.</div>
      </div>
    </aside>
    <main className="auth-main" aria-labelledby="auth-title">
      <div className="auth-card">
        <header className="auth-intro">
          <h1 id="auth-title">{title}</h1>
          <p>{description}</p>
        </header>
        {children}
      </div>
    </main>
  </div>;
}
