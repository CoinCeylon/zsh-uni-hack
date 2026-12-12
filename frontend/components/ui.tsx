import Image from 'next/image';
import { ArrowDownRight, ArrowUpRight, CircleAlert, LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';

export const label = (value: string) => value.replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase());
export const dateTime = (value: string) =>
  new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' }).format(new Date(value)) + ' UTC';

export function LogoMark({ size, className }: { size: number; className?: string }) {
  return <Image src="/cybersecurity-logo.svg" width={size} height={size} alt="" className={className} unoptimized />;
}

export function Brand() {
  return <div className="brand"><span className="brand-mark"><LogoMark size={54} /></span><div>CyberShield<span>EXCHANGE</span></div></div>;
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
export function Panel({ title, description, action, children }: { title: string; description?: string; action?: ReactNode; children: ReactNode }) {
  return <section className="panel">
    <div className="panel-heading"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</div>
    {children}
  </section>;
}
export function TextAction({ children, onClick, down }: { children: ReactNode; onClick: () => void; down?: boolean }) {
  const Icon = down ? ArrowDownRight : ArrowUpRight;
  return <button type="button" className="text-action" onClick={onClick}>{children}<Icon size={15} /></button>;
}
