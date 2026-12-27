import type { ReactNode } from 'react';

export const accountCard = 'account-settings-group @container rounded-card pearl-card';
export const accountGroupGap = 'grid grid-cols-[minmax(0,1fr)] gap-2';

type AccountGroupProps = { title: string; className?: string; children: ReactNode };

export function AccountGroup({ title, className = '', children }: Readonly<AccountGroupProps>) {
  return (
    <div className={`${accountGroupGap} ${className}`}>
      <h2 className="px-1 text-body font-bold">{title}</h2>
      <div className={accountCard}>{children}</div>
    </div>
  );
}
