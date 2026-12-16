import { LoadProblemCard } from '../../../shared/ui/LoadProblemCard';
import type { SavedSet } from '../application/library';
import type { LibraryRouteData } from './LibraryRoute';
import type { useSavedSet } from './useSavedSets';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { LoadingPlaceholder } from '../../../shared/ui/LoadingFeedback';

export function SavedSetDetails({
  set,
  linkedSet: { browser, cards, search },
  showLoading,
  username,
  backTo,
  onRemoved,
}: Readonly<{
  set: SavedSet;
  linkedSet: LibraryRouteData['linkedSet'];
  showLoading: boolean;
  username: string;
  backTo: string;
  onRemoved: (title: string, restoreFocus: boolean) => void;
}>) {
  if (!browser) {
    return showLoading ? (
      <LoadingPlaceholder kind="rows" blue>
        Loading the saved reviewer…
      </LoadingPlaceholder>
    ) : null;
  }
  if ('error' in browser) throw browser.error;
  const SavedSetBrowser = browser.component;
  return (
    <SavedSetBrowser
      key={`${username}:${set.id}`}
      set={set}
      cards={cards}
      search={search}
      showLoading={showLoading}
      username={username}
      backTo={backTo}
      onRemoved={onRemoved}
    />
  );
}

export function SavedSetLoadFeedback({
  selectedSet,
  unavailable,
  showNotice,
}: Readonly<{
  selectedSet: ReturnType<typeof useSavedSet>;
  unavailable: boolean;
  showNotice: boolean;
}>) {
  if (unavailable) return <ProblemMessage>This reviewer is no longer in your Library.</ProblemMessage>;
  if (showNotice)
    return (
      <LoadingPlaceholder kind="rows" blue>
        Loading the saved reviewer…
      </LoadingPlaceholder>
    );
  if (!selectedSet.isError) return null;
  return (
    <LoadProblemCard
      title="This saved reviewer couldn’t load"
      onRetry={() => void selectedSet.refetch()}
      retrying={selectedSet.isFetching}
      retryLabel="Retry saved reviewer"
    />
  );
}
