import { Search } from 'lucide-react';
import type { ReactNode } from 'react';
import { MessageCard } from './MessageCard';

export function SearchResultStatus({
  children,
  hasMatches = false,
  actions,
}: Readonly<{ children: string; hasMatches?: boolean; actions?: ReactNode }>) {
  return (
    <output className={hasMatches ? 'sr-only' : 'block'}>
      {hasMatches ? (
        children
      ) : (
        <MessageCard icon={Search} heading="p" title="No matches" actions={actions}>
          {children}
        </MessageCard>
      )}
    </output>
  );
}
