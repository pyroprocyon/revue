import { Fragment, useId, type ReactNode, type Ref } from 'react';
import type { Deck, DeckCard, DeckProgress } from '../application/decks';
import { SearchResultStatus } from '../../../shared/ui/SearchResultStatus';
import { CardActionButton, selectCardsButton } from './CardActionButton';
import { CardListRow, cardListQuestion } from './CardListRow';
import { useActionLongPress } from './useActionLongPress';
import { cardExtras } from './CardPreview';
import { ROW_SELECTION_HINT, moveRowSelection } from './rowSelection';
import { PinnedFill } from '../../../shared/ui/PinnedFill';

/** Counts are left out while searching, because they cover the whole deck. */
export type CardGroups = { due: number; other: number; counted: boolean };

export function cardGroups(deck: Deck, progress: DeckProgress | undefined, search: string): CardGroups | undefined {
  if (deck.archived || !progress?.dueCards) return undefined;
  return { due: progress.dueCards, other: deck.cardCount - progress.dueCards, counted: !search };
}

type DeckCardListProps = {
  cards: DeckCard[];
  dueIds: ReadonlySet<string>;
  groups?: CardGroups;
  emptyState: ReactNode;
  /** Wide screens select a card for the side pane; phones open it full screen. */
  wide: boolean;
  phoneActions?: boolean;
  selectedId: string | null;
  onOpen: (card: DeckCard) => void;
  resultsRef: Ref<HTMLElement>;
  onActions?: (id: string | null, trigger: HTMLElement) => void;
};

export function DeckCardsHeader({
  tools,
  pagination,
  besideStudyPanel = false,
}: Readonly<{ tools: ReactNode; pagination: ReactNode; besideStudyPanel?: boolean }>) {
  if (!tools && !pagination) return null;
  // The study panel's buttons sit inside its inset and 1px border, so the rows beside it start that far down.
  return (
    <fieldset
      className={`deck-cards-header col-span-full min-w-0 ${besideStudyPanel ? 'pt-[calc(var(--action-frame-inset)_+_1px)]' : ''}`}
    >
      <legend className="sr-only">Cards header</legend>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {tools}
        {pagination && <div className="ml-auto">{pagination}</div>}
      </div>
      <PinnedFill />
    </fieldset>
  );
}

export function CardListEmptyState({
  search,
  paginated,
  emptyMessage,
}: Readonly<{ search: string; paginated: boolean; emptyMessage?: string }>) {
  if (!paginated && search) return <SearchResultStatus>No cards match your search.</SearchResultStatus>;
  const message = paginated ? 'There are no cards on this page.' : emptyMessage;
  return message ? <output className="block text-body text-muted">{message}</output> : null;
}

function CardGroupLabel({ due, groups }: Readonly<{ due: boolean; groups: CardGroups }>) {
  return (
    <li className="deck-card-group-label" data-due={due || undefined}>
      <h2>
        {due ? 'Due now' : 'Other cards'}
        {groups.counted && <span className="deck-card-group-count"> · {due ? groups.due : groups.other}</span>}
      </h2>
    </li>
  );
}

export function DeckCardList({
  cards,
  dueIds,
  groups,
  emptyState,
  wide,
  phoneActions = false,
  selectedId,
  onOpen,
  resultsRef,
  onActions,
}: Readonly<DeckCardListProps>) {
  const listActions = phoneActions ? undefined : onActions;
  const hold = useActionLongPress((id, trigger) => listActions?.(id, trigger), 'card', Boolean(listActions));
  const keysHintId = useId();
  const dotColumn = cards.some((card) => dueIds.has(card.id));
  // One row stays reachable by Tab even when the pane shows something other than a card.
  const tabStopId = cards.some((card) => card.id === selectedId) ? selectedId : cards[0]?.id;
  return (
    <section
      {...(listActions && hold)}
      ref={resultsRef}
      aria-label="Cards"
      tabIndex={-1}
      className="min-w-0 outline-none"
    >
      {cards.length === 0 && emptyState}
      {cards.length > 0 && listActions && (
        <button
          type="button"
          aria-haspopup="dialog"
          className={`${selectCardsButton} mb-2`}
          onClick={(event) => listActions(null, event.currentTarget)}
        >
          Select cards
        </button>
      )}
      {cards.length > 0 && (
        <ul
          aria-label="Cards"
          data-due-column={dotColumn || undefined}
          data-wide={wide || undefined}
          data-phone-actions={phoneActions || undefined}
          className="deck-card-list loading-reveal @container/cards grid rounded-card pearl-tile pearl-card-tinted-wash pearl-tile-drop-behind p-1"
        >
          {cards.map((card, index) => {
            const due = dueIds.has(card.id);
            const startsGroup = groups && (index === 0 || due !== dueIds.has(cards[index - 1].id));
            return (
              <Fragment key={card.id}>
                {startsGroup && <CardGroupLabel due={due} groups={groups} />}
                <li className="grid min-w-0">
                  <div className="flex min-w-0 items-center">
                    <CardRow
                      card={card}
                      due={due}
                      dotColumn={dotColumn}
                      wide={wide}
                      phoneActions={phoneActions}
                      selected={wide && card.id === selectedId}
                      tabStop={card.id === tabStopId}
                      keysHintId={keysHintId}
                      onOpen={onOpen}
                      canHold={Boolean(listActions)}
                    />
                    {listActions && (!wide || card.id === tabStopId) && (
                      <CardActionButton question={card.question} onOpen={(trigger) => listActions(card.id, trigger)} />
                    )}
                  </div>
                </li>
              </Fragment>
            );
          })}
        </ul>
      )}
      {wide && (
        <p id={keysHintId} hidden>
          {ROW_SELECTION_HINT}
        </p>
      )}
    </section>
  );
}

type CardRowProps = {
  card: DeckCard;
  due: boolean;
  dotColumn: boolean;
  wide: boolean;
  phoneActions: boolean;
  selected: boolean;
  tabStop: boolean;
  keysHintId: string;
  canHold: boolean;
  onOpen: (card: DeckCard) => void;
};

function CardRow({
  card,
  due,
  dotColumn,
  wide,
  phoneActions,
  selected,
  tabStop,
  keysHintId,
  onOpen,
  canHold,
}: Readonly<CardRowProps>) {
  const extras = cardExtras(card);
  const described = [due && 'Due today', ...extras.map(({ label }) => label)].filter(Boolean).join(', ');
  return (
    <CardListRow
      indicator={wide ? undefined : 'open'}
      data-card-row={card.id}
      data-card-hold={canHold ? card.id : undefined}
      aria-pressed={wide ? selected : undefined}
      tabIndex={wide && !tabStop ? -1 : undefined}
      aria-describedby={wide && tabStop ? keysHintId : undefined}
      aria-haspopup={wide ? undefined : 'dialog'}
      onClick={() => onOpen(card)}
      onKeyDown={wide ? moveRowSelection : undefined}
      className={`my-0.5 min-h-target-fixed flex-1 scroll-mt-[calc(var(--deck-toolbar-bottom,0px)_+_var(--deck-cards-header-pinned,0px)_+_0.5rem)] py-3 ${phoneActions ? '' : '@max-[20rem]/cards:grid-cols-1'} ${wide ? 'grid-cols-1' : 'grid-cols-[minmax(0,1fr)_auto]'}`}
    >
      <span
        className={`grid min-w-0 gap-x-(--card-due-size) ${dotColumn ? 'grid-cols-[var(--card-due-size)_minmax(0,1fr)]' : 'grid-cols-1'}`}
      >
        {dotColumn && (
          <span
            aria-hidden="true"
            className={`size-(--card-due-size) self-center rounded-full ${due ? 'bg-due' : ''}`}
          />
        )}
        <span className="min-w-0">
          <span
            className={`${cardListQuestion} @min-[20rem]/workspace:@max-[20rem]/cards:line-clamp-3 @max-[20rem]/workspace:line-clamp-5`}
          >
            {card.question}
          </span>
          {extras.length > 0 && (
            <span aria-hidden="true" className="mt-1.5 flex h-4 items-center gap-1.5 text-muted">
              {extras.map(({ label, icon: Icon }) => (
                <Icon key={label} className="size-3.5 shrink-0" />
              ))}
            </span>
          )}
          {described && <span className="sr-only">{described}</span>}
        </span>
      </span>
    </CardListRow>
  );
}
