import { SearchField } from '../../../shared/ui/SearchField';
import { useCallback, useEffect, useRef, useState, type ComponentPropsWithRef, type SubmitEvent } from 'react';
import { CARD_SEARCH_MAX_LENGTH } from '../application/decks';
import { useReadDeckDrafts, useHasUnsavedDeckChanges } from './UnsavedDeckChanges';

const SERVER_SEARCH_DELAY_MS = 300;
// Each search rewrites the URL, and WebKit refuses more than 100 URL rewrites in 10 seconds.
const LOADED_SEARCH_DELAY_MS = 150;

export function DeckSearch({
  term,
  onSearch,
  onClear,
  searchesLoadedCards = false,
  focusOnMount = false,
}: Readonly<{
  term: string;
  onSearch: (value: string) => void;
  onClear: () => void;
  searchesLoadedCards?: boolean;
  focusOnMount?: boolean;
}>) {
  const [input, setInput] = useState({ term, value: term, requestedTerm: null as string | null });
  const [composing, setComposing] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const hasCurrentDrafts = useReadDeckDrafts();
  const hasDrafts = useHasUnsavedDeckChanges();
  const value = input.value.trim();
  const searchDelayMs = searchesLoadedCards ? LOADED_SEARCH_DELAY_MS : SERVER_SEARCH_DELAY_MS;
  if (input.term !== term) {
    setInput({ term, value: term === input.requestedTerm ? input.value : term, requestedTerm: null });
  }

  useEffect(() => {
    if (focusOnMount) field.current?.focus();
  }, [focusOnMount]);

  const applySearch = useCallback(
    (nextTerm: string) => {
      setInput((current) => ({ ...current, requestedTerm: nextTerm }));
      onSearch(nextTerm);
    },
    [onSearch],
  );

  useEffect(() => {
    if (value === term || composing || hasDrafts) return;
    timer.current = window.setTimeout(() => {
      if (!hasCurrentDrafts?.()) applySearch(value);
    }, searchDelayMs);
    return () => window.clearTimeout(timer.current);
  }, [applySearch, composing, hasCurrentDrafts, hasDrafts, searchDelayMs, term, value]);

  function search(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (composing || value === term) return;
    window.clearTimeout(timer.current);
    applySearch(value);
  }

  function clear() {
    window.clearTimeout(timer.current);
    setInput((current) => ({ ...current, value: '', requestedTerm: '' }));
    field.current?.focus();
    onClear();
  }

  return (
    <form
      aria-label="Search this deck"
      role="search"
      onSubmit={search}
      className="flex min-w-32 flex-1 basis-0 flex-wrap items-center gap-y-1 @min-[38rem]:min-w-40"
    >
      <CardSearchField
        ref={field}
        value={input.value}
        onChange={(event) => {
          const nextValue = event.target.value;
          setInput((current) => ({ ...current, value: nextValue }));
        }}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        onClear={clear}
      />
      {hasDrafts && value !== term && (
        <output className="basis-full text-support text-muted">Finish editing to update results.</output>
      )}
    </form>
  );
}

type CardSearchFieldProps = Omit<
  ComponentPropsWithRef<typeof SearchField>,
  'label' | 'clearLabel' | 'enterKeyHint' | 'maxLength' | 'containerClassName' | 'onKeyDown'
>;

export function CardSearchField({
  onClear,
  value,
  placeholder = 'Search cards',
  ...input
}: Readonly<CardSearchFieldProps>) {
  return (
    <SearchField
      {...input}
      value={value}
      onClear={onClear}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing || !value) return;
        event.preventDefault();
        onClear();
      }}
      label="Search cards"
      clearLabel="Clear card search"
      enterKeyHint="search"
      placeholder={placeholder}
      maxLength={CARD_SEARCH_MAX_LENGTH}
    />
  );
}
