import { SearchField } from '../../../shared/ui/SearchField';
import { useCallback, useEffect, useRef, useState, type ComponentPropsWithRef, type SubmitEvent } from 'react';
import { CARD_SEARCH_MAX_LENGTH } from '../application/decks';
import { useReadDeckDrafts, useHasUnsavedDeckChanges } from './UnsavedDeckChanges';

const SEARCH_DELAY_MS = 300;

export function DeckSearch({
  term,
  onSearch,
  onClear,
  focusOnMount = false,
  compact = false,
}: Readonly<{
  term: string;
  onSearch: (value: string) => void;
  onClear: () => void;
  focusOnMount?: boolean;
  compact?: boolean;
}>) {
  const [input, setInput] = useState({ term, value: term, requestedTerm: null as string | null });
  const [composing, setComposing] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const hasCurrentDrafts = useReadDeckDrafts();
  const hasDrafts = useHasUnsavedDeckChanges();
  const value = input.value.trim();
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
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer.current);
  }, [applySearch, composing, hasCurrentDrafts, hasDrafts, term, value]);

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
      className={`flex flex-1 basis-0 flex-wrap items-center gap-y-1 ${compact ? 'min-w-[min(6.5rem,100%)]' : 'min-w-32 @min-[38rem]:min-w-40'}`}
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
        placeholder={compact ? 'Search' : undefined}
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
