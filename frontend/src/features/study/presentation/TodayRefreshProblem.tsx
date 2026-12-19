import { useCallback, useContext, type RefObject } from 'react';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { InlineRetryPanel } from '../../../shared/ui/InlineRetryPanel';
import type { useTodayQueue } from './ReviewProvider';

export function TodayRefreshProblem({
  query,
  focusAfterRetry,
}: Readonly<{ query: ReturnType<typeof useTodayQueue>; focusAfterRetry: RefObject<HTMLElement | null> }>) {
  const requestFocus = useContext(FocusRequestContext);
  const retryButton = useCallback(
    (button: HTMLButtonElement) => () => {
      if (document.activeElement === button) requestFocus(focusAfterRetry.current);
      else if (document.activeElement === document.body) requestFocus(focusAfterRetry.current, button);
    },
    [requestFocus, focusAfterRetry],
  );
  if (!query.isError || !query.data) return null;

  return (
    <InlineRetryPanel
      className="max-w-none!"
      message="Your review couldn’t refresh. Check your connection and try again."
      onRetry={() => void query.refetch({ cancelRefetch: false })}
      retryLabel={query.isFetching ? 'Retrying…' : undefined}
      retryRef={retryButton}
    />
  );
}
