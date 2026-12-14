import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Account } from '../lib/contracts';

export function AccountMenu({ account, expanded, onToggle, children }: {
  account: Account;
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const initials = account.displayName.trim().split(/\s+/).slice(0, 2)
    .map((name) => name[0]).join('').toUpperCase();

  return <div className="menu-anchor">
    <button type="button" className="account-button" aria-label="Account menu" aria-expanded={expanded} onClick={onToggle}>
      <span className="avatar">{initials}</span>
      <span className="account-name">{account.displayName}<small>{account.role === 'admin' ? 'Administrator' : 'Company analyst'}</small></span>
      <ChevronDown size={15} aria-hidden="true" />
    </button>
    {expanded && <div className="dropdown account-dropdown">{children}</div>}
  </div>;
}
