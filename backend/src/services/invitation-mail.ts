import { spawn } from 'node:child_process';
import type { InvitationPreviewDto } from '../types/domain.js';

export async function deliverInvitation(invitation: InvitationPreviewDto): Promise<'sent' | 'manual' | 'failed'> {
  const sender = process.env.INVITATION_MAIL_FROM;
  const publicUrl = process.env.CYBERSHIELD_PUBLIC_URL;
  if (!sender || !publicUrl) return 'manual';

  let link: URL;
  try {
    link = new URL('/sign-in', publicUrl);
    if (link.protocol !== 'https:' || !/^[\w.+-]+@[\w.-]+$/.test(sender)) return 'failed';
  } catch {
    return 'failed';
  }
  link.hash = new URLSearchParams({ invite: invitation.invitation }).toString();

  const body = [
    'From: ' + sender,
    'To: ' + invitation.email,
    'Subject: Your CyberShield analyst invitation',
    'Content-Type: text/plain; charset=UTF-8',
    '',
    'First login: ' + link.href,
    'Username: ' + invitation.username,
    'Initial password: ' + invitation.initialPassword,
    '',
    'The invitation expires after 24 hours. Change your password when you sign in.',
    '',
  ].join('\r\n');

  return new Promise((resolve) => {
    const mail = spawn('/usr/sbin/sendmail', ['-i', '-t'], {
      stdio: ['pipe', 'ignore', 'ignore'],
      signal: AbortSignal.timeout(10_000),
    });
    mail.once('error', () => resolve('failed'));
    mail.stdin.once('error', () => resolve('failed'));
    mail.once('close', (code) => resolve(code === 0 ? 'sent' : 'failed'));
    mail.stdin.end(body);
  });
}
