import Image from 'next/image';
import { ArrowDownRight, ArrowUpRight, CircleAlert, LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';

export const label = (value: string) => value.replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase());
export const dateTime = (value: string) =>
  new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' }).format(new Date(value)) + ' UTC';

export function LogoMark({ size, className, dark = false }: { size: number; className?: string; dark?: boolean }) {
  return <Image src={dark ? '/cybersecurity-logo-dark.svg' : '/cybersecurity-logo.svg'} width={size} height={size} alt="" className={className} unoptimized />;
}

export function Brand() {
  return <div className="brand"><span className="brand-mark"><LogoMark size={54} /></span><span>CyberShield</span></div>;
}
export function Badge({ value }: { value: string }) {
  return <span className={'badge ' + value.toLowerCase().replaceAll(' ', '-')}><i />{label(value)}</span>;
}
export function Empty({ text }: { text: string }) {
  return <div className="empty">{text}</div>;
}
export function Loading() {
  return <div className="empty"><LoaderCircle size={19} className="spin" /> Loading…</div>;
}
export function ErrorNotice({ text }: { text: string }) {
  return <p className="error-notice" role="alert"><CircleAlert size={16} />{text}</p>;
}
export function Panel({ title, description, action, children, className = '' }: {
  title: string; description?: string; action?: ReactNode; children: ReactNode; className?: string;
}) {
  return <section className={`panel ${className}`.trim()}>
    <div className="panel-heading"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</div>
    {children}
  </section>;
}
export function TableRegion({ label, children }: { label: string; children: ReactNode }) {
  return <div className="table-wrap" tabIndex={0} role="region" aria-label={label}>{children}</div>;
}

export function Filter({ name, value, options, onChange, allLabel = 'All ' + name.toLowerCase() }: { name: string; allLabel?: string; value: string; options: readonly string[]; onChange: (value: string) => void }) {
  return <select className="filter" aria-label={name} value={value} onChange={(event) => onChange(event.target.value)}>
    <option value="">{allLabel}</option>{options.map((option) => <option key={option} value={option}>{label(option)}</option>)}
  </select>;
}

export function TextAction({ children, onClick, down }: { children: ReactNode; onClick: () => void; down?: boolean }) {
  const Icon = down ? ArrowDownRight : ArrowUpRight;
  return <button type="button" className="text-action" onClick={onClick}>{children}<Icon size={15} /></button>;
}
