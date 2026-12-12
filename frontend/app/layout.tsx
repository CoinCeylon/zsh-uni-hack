import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'CyberShield Exchange',
  description: 'Consortium threat intelligence workspace',
  icons: { icon: '/cybersecurity-logo-dark.svg' },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
