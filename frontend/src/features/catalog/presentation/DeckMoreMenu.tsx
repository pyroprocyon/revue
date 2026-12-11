import { Ellipsis, SlidersHorizontal, SquareCheckBig, Target } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type Ref, type RefObject } from 'react';
import { IconButton } from '../../../shared/ui/IconButton';
import { SegmentedChoice } from '../../../shared/ui/SegmentedChoice';
import { isTextEntryField } from '../../../shared/ui/textEntryField';
import { useCloseWhenOutside } from '../../../shared/ui/useCloseWhenOutside';
import { visibleViewportEdges } from '../../../shared/ui/useSoftwareKeyboard';
import { cardToolButton } from './CardListTools';
import { deckActionMenuDivider, deckActionMenuRow } from './DeckActionModal';
import { dueChoices, type DueFilterProps } from './DueFilter';

export type DeckSettingsControl = { id: string; open: boolean; onToggle: () => void; label?: string };

const menuItem = `${deckActionMenuRow.addCards} w-full text-ink`;

export function DeckMoreMenu({
  filter,
  dueCards,
  onFocusPractice,
  onSelectCards,
  settings,
  settingsButton,
}: Readonly<{
  filter?: DueFilterProps;
  dueCards: number;
  onFocusPractice?: (trigger: HTMLButtonElement) => void;
  onSelectCards?: (trigger: HTMLButtonElement) => void;
  settings: DeckSettingsControl;
  settingsButton?: Ref<HTMLButtonElement>;
}>) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const showingDueOnly = filter?.dueOnly ?? false;
  useCloseWhenOutside(open, container, setOpen);
  useMenuInsideRow(open, container, menu);
  useOpenMenuInView(open, menu);

  function closeThen(action: () => void) {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
    action();
  }

  function closeOnEscape(event: KeyboardEvent) {
    if (!open || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    closeThen(() => undefined);
  }

  return (
    <div ref={container} className="relative shrink-0">
      <IconButton
        ref={(button) => {
          trigger.current = button;
          assignRef(settingsButton, button);
        }}
        label={showingDueOnly ? 'More actions, showing due cards only' : 'More actions'}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(!open)}
        onKeyDown={closeOnEscape}
        className={`${cardToolButton} relative`}
      >
        <Ellipsis aria-hidden="true" className="size-5" />
        {showingDueOnly && (
          <span aria-hidden="true" className="absolute end-0.5 top-0.5 size-3 rounded-full bg-due ring-2 ring-page" />
        )}
      </IconButton>
      <div ref={menu} id={menuId} hidden={!open} className="library-actions-menu deck-more-menu">
        {onFocusPractice && (
          <button
            type="button"
            aria-haspopup="dialog"
            className={menuItem}
            onKeyDown={closeOnEscape}
            onClick={() =>
              closeThen(() => {
                if (trigger.current) onFocusPractice(trigger.current);
              })
            }
          >
            <Target aria-hidden="true" className="size-4 shrink-0" />
            Focus practice
          </button>
        )}
        {filter && (
          <>
            <fieldset className="card-scope-options grid">
              <legend className="px-3 pt-1 pb-0.5 text-support font-semibold text-muted">Show</legend>
              {dueChoices.map((choice) => (
                <SegmentedChoice
                  key={choice.label}
                  selected={filter.dueOnly === choice.dueOnly}
                  className={`${menuItem} aria-pressed:bg-accent-soft aria-pressed:text-accent-strong`}
                  onKeyDown={closeOnEscape}
                  onClick={() =>
                    closeThen(() => {
                      if (filter.dueOnly !== choice.dueOnly) filter.onChange(choice.dueOnly);
                    })
                  }
                >
                  <span className="flex-1">{choice.label}</span>{' '}
                  {choice.dueOnly && <span className="text-support font-semibold text-muted">{dueCards}</span>}
                </SegmentedChoice>
              ))}
            </fieldset>
            <div className={`${deckActionMenuDivider} mb-1`} />
          </>
        )}
        {onSelectCards && (
          <button
            type="button"
            aria-haspopup="dialog"
            className={menuItem}
            onKeyDown={closeOnEscape}
            onClick={() =>
              closeThen(() => {
                if (trigger.current) onSelectCards(trigger.current);
              })
            }
          >
            <SquareCheckBig aria-hidden="true" className="size-4 shrink-0" />
            Select cards
          </button>
        )}
        <button
          type="button"
          aria-expanded={settings.open}
          aria-controls={settings.id}
          className={menuItem}
          onKeyDown={closeOnEscape}
          onClick={() => closeThen(settings.onToggle)}
        >
          <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
          {settings.label ?? 'Deck settings'}
        </button>
      </div>
    </div>
  );
}

function useMenuInsideRow(open: boolean, anchor: RefObject<HTMLElement | null>, menu: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const button = anchor.current;
    const list = menu.current;
    const row = button?.parentElement;
    if (!open || !button || !list || !row) return;
    const place = () => keepMenuInsideRow(button, list, row);
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, anchor, menu]);
}

function useOpenMenuInView(open: boolean, menu: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const list = menu.current;
    if (!open || !list) return;
    scrollMenuIntoView(list);
    const fit = () => keepMenuAboveTabBar(list);
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [open, menu]);
}

function scrollMenuIntoView(list: HTMLElement) {
  list.style.removeProperty('--more-menu-max-height');
  list.scrollTop = 0;
  const menuTop = list.getBoundingClientRect().top;
  const pageScroll = window.scrollY;
  list.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  const menuMoved = list.getBoundingClientRect().top !== menuTop;
  if (!menuMoved && window.scrollY !== pageScroll) window.scrollTo({ top: pageScroll, behavior: 'instant' });
}

function keepMenuAboveTabBar(list: HTMLElement) {
  const tabBarSpace = Number.parseFloat(getComputedStyle(list).scrollMarginBlockEnd) || 0;
  const menuTop = list.getBoundingClientRect().top;
  const visible = visibleViewportEdges(isTextEntryField(document.activeElement));
  const room = Math.min(window.innerHeight - tabBarSpace, visible.bottom) - menuTop;
  if (list.scrollHeight <= room) {
    list.style.removeProperty('--more-menu-max-height');
    return;
  }
  const contentTop = menuTop - list.scrollTop;
  const rowMiddles = [...list.querySelectorAll('button')].map((row) => {
    const bounds = row.getBoundingClientRect();
    return (bounds.top + bounds.bottom) / 2 - contentTop;
  });
  const halfShownRow = rowMiddles.findLast((middle) => middle <= room) ?? room;
  list.style.setProperty('--more-menu-max-height', `${halfShownRow}px`);
}

function keepMenuInsideRow(button: HTMLElement, list: HTMLElement, row: HTMLElement) {
  const rowEnd = row.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(row).paddingRight);
  const overflow = button.getBoundingClientRect().left + list.offsetWidth - rowEnd;
  list.style.setProperty('--more-menu-start', `${Math.min(0, -overflow)}px`);
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === 'function') ref(value);
  else if (ref) ref.current = value;
}
