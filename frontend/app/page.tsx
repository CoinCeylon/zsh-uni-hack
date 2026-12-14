import type { Metadata } from 'next';
import { Landing } from './welcome/landing';
import './welcome/landing.css';

export const metadata: Metadata = {
  title: 'CyberShield | Share privately. Warn together.',
  description: 'See how security teams share threat indicators privately and warn each other about emerging campaigns.',
};

export default function Home() {
  return <Landing />;
}
