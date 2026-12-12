import { Search } from 'lucide-react';
import { useContext, useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode, type RefObject } from 'react';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { cardToolButton } from './CardListTools';

type Props = Readonly<{
  search: ReactNode;
  controls: ReactNode;
  searchLabel: string;
  expandable: boolean;
  term: string;
  inputRef: RefObject<HTMLInputElement | null>;
  onCancel: () => void;
}>;

export function SearchWithControls({ search, controls, searchLabel, expandable, term, inputRef, onCancel }: Props) {
  const [opened, setOpened] = useState(false);
  const [editing, setEditing] = useState(false);
  const searchButton = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const requestFocus = useContext(FocusRequestContext);
  const hasTerm = Boolean(term);
  const open = expandable && (opened || (hasTerm && editing));

  useLayoutEffect(() => {
    if (opened) inputRef.current?.focus();
  }, [opened, inputRef]);

  function leave(event: FocusEvent) {
    const next = event.relatedTarget;
    if (next instanceof Node && (field.current?.contains(next) || next === cancelButton.current)) return;
    setEditing(false);
    setOpened(false);
  }

  function cancel() {
    onCancel();
    setOpened(false);
    requestAnimationFrame(() => {
      const button = searchButton.current;
      requestFocus(button?.getClientRects().length ? button : inputRef.current);
    });
  }

  return (
    <div
      className="search-with-controls"
      data-expandable={expandable || undefined}
      data-open={open || undefined}
      data-term={hasTerm || undefined}
    >
      <button
        ref={searchButton}
        type="button"
        aria-label={hasTerm ? `${searchLabel}: ${term}` : searchLabel}
        onClick={() => setOpened(true)}
        className={`search-with-controls-open ${cardToolButton}`}
      >
        <Search aria-hidden="true" className="size-5" />
      </button>
      <div
        ref={field}
        className="search-with-controls-field"
        onFocus={(event) => {
          if (event.target === inputRef.current) setEditing(true);
        }}
        onBlur={leave}
      >
        {search}
      </div>
      <div className="search-with-controls-side">{controls}</div>
      {expandable && (open || hasTerm) && (
        <button
          ref={cancelButton}
          type="button"
          onPointerDown={(event) => event.preventDefault()}
          onClick={cancel}
          onBlur={leave}
          className="search-with-controls-cancel pressable min-h-target shrink-0 items-center rounded-full px-2 text-label font-semibold text-accent"
        >
          Cancel
        </button>
      )}
    </div>
  );
}
