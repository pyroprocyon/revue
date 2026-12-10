import type { SavedSet } from '../application/library';
import type { LibraryRouteData } from './LibraryRoute';
import type { useSavedSet } from './useSavedSets';
import { InlineWarning } from '../../../shared/ui/InlineWarning';
import { LoadingPlaceholder } from '../../../shared/ui/LoadingFeedback';
import { secondaryButton } from '../../../shared/ui/buttonStyles';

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
  if (unavailable)
    return (
      <p role="alert">
        <InlineWarning>This reviewer is no longer in your Library.</InlineWarning>
      </p>
    );
  if (showNotice)
    return (
      <LoadingPlaceholder kind="rows" blue>
        Loading the saved reviewer…
      </LoadingPlaceholder>
    );
  if (!selectedSet.isError) return null;
  return (
    <>
      <p role="alert" className="mb-4">
        <InlineWarning>This saved reviewer couldn’t load. Check your connection and try again.</InlineWarning>
      </p>
      <button
        type="button"
        className={secondaryButton}
        onClick={() => void selectedSet.refetch()}
        disabled={selectedSet.isFetching}
      >
        {selectedSet.isFetching ? 'Retrying…' : 'Retry saved reviewer'}
      </button>
    </>
  );
}
