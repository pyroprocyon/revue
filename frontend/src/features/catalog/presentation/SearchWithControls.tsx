import { Search } from 'lucide-react';
import { useContext, useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode, type RefObject } from 'react';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { useFocusThroughMove } from '../../../shared/ui/useFocusThroughMove';
import { textButton } from '../../../shared/ui/buttonStyles';
import { cardToolButton } from './CardListTools';

type Props = Readonly<{
  search: ReactNode;
  controls: ReactNode;
  controlsFirst: boolean;
  searchLabel: string;
  expandable: boolean;
  term: string;
  inputRef: RefObject<HTMLInputElement | null>;
  onCancel: () => void;
}>;

export function SearchWithControls({
  search,
  controls,
  controlsFirst,
  searchLabel,
  expandable,
  term,
  inputRef,
  onCancel,
}: Props) {
  const [opened, setOpened] = useState(false);
  const [editing, setEditing] = useState(false);
  const searchButton = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const requestFocus = useContext(FocusRequestContext);
  useFocusThroughMove(controlsFirst);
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

  const side = (
    <div key="controls" className="search-with-controls-side">
      {controls}
    </div>
  );

  return (
    <div
      className="search-with-controls"
      data-expandable={expandable || undefined}
      data-open={open || undefined}
      data-term={hasTerm || undefined}
    >
      {controlsFirst && side}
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
        className="search-with-controls-field library-search-field"
        onFocus={(event) => {
          if (event.target === inputRef.current) setEditing(true);
        }}
        onBlur={leave}
      >
        {search}
      </div>
      {!controlsFirst && side}
      {expandable && (open || hasTerm) && (
        <button
          ref={cancelButton}
          type="button"
          onPointerDown={(event) => event.preventDefault()}
          onClick={cancel}
          onBlur={leave}
          className={`search-with-controls-cancel ${textButton}`}
        >
          Cancel
        </button>
      )}
    </div>
  );
}
