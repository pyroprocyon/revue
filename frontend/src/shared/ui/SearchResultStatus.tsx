import { Search } from 'lucide-react';
import type { ReactNode } from 'react';
import { accentSecondaryButton } from './buttonStyles';
import { usePageHeadingFocus } from './FocusRequestContext';
import { MessageCard } from './MessageCard';

const NO_MATCHES = 'No matches';

export function noMatchesText(items: string, term: string) {
  return `No ${items} match “${term.trim()}”.`;
}

/** Screen readers hear `announcement`, which leaves out the search, or they would repeat it on every key. */
export function SearchResultStatus({
  children,
  hasMatches = false,
  announcement = hasMatches ? children : NO_MATCHES,
  onClear,
  otherAction,
}: Readonly<{
  children: string;
  hasMatches?: boolean;
  announcement?: string;
  onClear: () => void;
  otherAction?: ReactNode;
}>) {
  const focusPageHeading = usePageHeadingFocus();

  function clear() {
    onClear();
    focusPageHeading();
  }

  return (
    <>
      <output className="sr-only">{announcement}</output>
      {!hasMatches && (
        <MessageCard
          icon={Search}
          heading="p"
          title={NO_MATCHES}
          actions={
            <>
              <button type="button" className={accentSecondaryButton} onClick={clear}>
                Clear search
              </button>
              {otherAction}
            </>
          }
        >
          {children}
        </MessageCard>
      )}
    </>
  );
}
