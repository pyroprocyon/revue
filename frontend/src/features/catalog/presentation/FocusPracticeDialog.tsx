import { ListChecks } from 'lucide-react';
import { memo, useCallback, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useNavigate } from 'react-router';
import { MAX_PRACTICE_CARDS, type DeckCard, type PracticeSuggestion } from '../application/decks';
import { inDeckOrder, planPractice } from '../application/practicePlan';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { practicePath } from '../../../shared/navigation/paths';
import { sessionSnapshot } from '../../../shared/navigation/sessionChanges';
import { indigoGlassButton, textButton } from '../../../shared/ui/buttonStyles';
import { bulkSelectionRow, bulkSelectionRows } from '../../../shared/ui/bulkSelectionStyles';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import { SelectionCheckbox } from '../../../shared/ui/SelectionCheckbox';
import { BulkSelectionLayout } from './BulkSelectionParts';
import { DeckActionModal } from '../../../shared/ui/DeckActionModal';
import {
  CardPickerSearch,
  CardPickerStatus,
  HiddenPicksNote,
  MoreCardsButton,
  usePicksOutsideList,
  useShowMoreCards,
  type Picks,
} from './CardPickerParts';
import { useDeckCards, useSearchesLoadedCards } from './useDecks';

export type FocusPracticeProps = Readonly<{
  username: string;
  deck: Readonly<{ id: string; title: string }>;
  suggestions: readonly PracticeSuggestion[];
  returnTo: string;
  onClose: () => void;
}>;

type Ratings = ReadonlyMap<string, PracticeSuggestion['rating']>;
type Choice = Readonly<{
  picked: Picks;
  ratings: Ratings;
  onToggle: (card: DeckCard, checked: boolean) => void;
}>;

const reasonOrder = { AGAIN: 0, HARD: 1 };
const missedFirst = (suggestions: readonly PracticeSuggestion[]) =>
  [...suggestions].sort((left, right) => reasonOrder[left.rating] - reasonOrder[right.rating]);
const ratingTags = {
  AGAIN: { label: 'Missed', className: 'bg-missed-soft' },
  HARD: { label: 'Hard', className: 'bg-hard-soft' },
};

export default function FocusPracticeDialog({
  username,
  deck,
  suggestions: offered,
  returnTo,
  onClose,
}: FocusPracticeProps) {
  const titleId = useId();
  // A refreshed list could drop cards that stay picked, with no row left to clear them, so the sheet keeps its first list.
  const [suggestions] = useState(() => missedFirst(offered));
  const [choosing, setChoosing] = useState(suggestions.length === 0);
  const [picked, setPicked] = useState<Picks>(() => new Map(suggestions.map(({ card }) => [card.id, card])));
  const navigate = useNavigate();
  const ratings: Ratings = new Map(suggestions.map(({ card, rating }) => [card.id, rating]));

  const onToggle = useCallback((card: DeckCard, checked: boolean) => {
    setPicked((current) => {
      if (checked === current.has(card.id) || (checked && current.size >= MAX_PRACTICE_CARDS)) return current;
      const next = new Map(current);
      if (checked) next.set(card.id, card);
      else next.delete(card.id);
      return next;
    });
  }, []);

  function start() {
    if (picked.size === 0) return;
    planPractice({
      username,
      session: sessionSnapshot(),
      deckId: deck.id,
      deckTitle: deck.title,
      cardIds: inDeckOrder(picked.keys()),
      returnTo,
    });
    void navigate(practicePath(deck.id));
  }

  const choice: Choice = { picked, ratings, onToggle };
  const layout = {
    headingId: titleId,
    title: 'Focus practice',
    selectedCount: picked.size,
    closeLabel: 'Close focus practice',
    onClose,
    actions: (
      <button type="button" disabled={picked.size === 0} onClick={start} className={indigoGlassButton}>
        {picked.size ? `Practice ${cardCountLabel(picked.size)}` : 'Practice'}
      </button>
    ),
  };
  return (
    <DeckActionModal headingId={titleId} view="select" onBack={onClose} onCloseGesture={onClose}>
      {choosing ? (
        <ChooseCards
          layout={layout}
          username={username}
          deckId={deck.id}
          suggestions={suggestions}
          focusList={suggestions.length > 0}
          {...choice}
        />
      ) : (
        <BulkSelectionLayout
          {...layout}
          description={
            <p className="mb-3 text-label text-muted">
              Revue picked cards you missed or found hard. Practice won’t change your schedule.
            </p>
          }
          belowList={
            <button type="button" onClick={() => setChoosing(true)} className={`${textButton} mt-2`}>
              <ListChecks aria-hidden="true" className="size-5 shrink-0" />
              Choose other cards
            </button>
          }
        >
          <CardGroup label="Suggested cards" cards={suggestions.map(({ card }) => card)} {...choice} />
        </BulkSelectionLayout>
      )}
    </DeckActionModal>
  );
}

type LayoutProps = Omit<Parameters<typeof BulkSelectionLayout>[0], 'children' | 'description' | 'belowList'>;

function ChooseCards({
  layout,
  username,
  deckId,
  suggestions,
  focusList,
  ...choice
}: Choice &
  Readonly<{
    layout: LayoutProps;
    username: string;
    deckId: string;
    suggestions: readonly PracticeSuggestion[];
    focusList: boolean;
  }>) {
  const [term, setTerm] = useState('');
  const cards = useDeckCards(username, deckId, { search: term });
  const searchesLoadedCards = useSearchesLoadedCards(deckKeys.cardPage, username, deckId);
  const list = useRef<HTMLDivElement>(null);
  const pages = cards.data?.pages;
  const more = useShowMoreCards(cards, list, (card) => suggestions.some((offer) => offer.card.id === card.id));

  const loaded = pages?.flatMap((page) => page.items) ?? [];
  const loadedById = new Map(loaded.map((card) => [card.id, card]));
  const suggestedIds = new Set(suggestions.map(({ card }) => card.id));
  const suggested = suggestions
    .filter(({ card }) => !term || loadedById.has(card.id))
    .map(({ card }) => loadedById.get(card.id) ?? card);
  const others = loaded.filter((card) => !suggestedIds.has(card.id));
  const shownIds = new Set([...suggested, ...others].map((card) => card.id));
  const { keptRows, hiddenCount } = usePicksOutsideList(choice.picked, shownIds, term);
  const rows = [...keptRows, ...suggested, ...others];
  useOtherCardsFocus(list, focusList && !term, !cards.isPending, others.length > 0 ? rows.length - others.length : -1);

  return (
    <BulkSelectionLayout
      {...layout}
      description={
        <>
          <p className="mb-3 text-label text-muted">
            Pick up to {MAX_PRACTICE_CARDS} cards. Practice won’t change your schedule.
          </p>
          <CardPickerSearch onSearch={setTerm} searchesLoadedCards={searchesLoadedCards} />
        </>
      }
      belowList={
        <>
          <HiddenPicksNote count={hiddenCount} />
          <output className="block text-label text-muted">
            {choice.picked.size >= MAX_PRACTICE_CARDS && (
              <span className="mt-3 block">You picked {MAX_PRACTICE_CARDS}, the most for one practice.</span>
            )}
          </output>
        </>
      }
    >
      <div ref={list} className={`min-w-0 ${bulkSelectionRows}`}>
        {rows.length > 0 && (
          <CardGroup
            label={term ? 'Matching cards' : 'Cards in this deck'}
            cards={rows}
            renderedRows={keptRows.length + suggested.length}
            {...choice}
          >
            {more && <MoreCardsButton {...more} />}
          </CardGroup>
        )}
        <CardPickerStatus list={list} cards={cards} term={term} empty={suggested.length === 0 && others.length === 0} />
      </div>
    </BulkSelectionLayout>
  );
}

/**
 * The maintainer chose on December 11, 2026 to open the checklist at the first card that isn't suggested. Otherwise a
 * 390 x 763 phone opened it showing the same suggested cards as the sheet, with no sign of the rest of the deck. The list
 * scrolls a hidden card to its middle, because scrolling it just into view could line the rows up with both list edges
 * and still hide that the list scrolls. Scrolling the whole sheet to it hid the title and Close on landscape phones.
 * Five suggestions fill the limit and disable that card, so focus goes to the nearest enabled row above it.
 */
function useOtherCardsFocus(
  list: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  loaded: boolean,
  firstOther: number,
) {
  const waiting = useRef<{ box: HTMLInputElement; checked: boolean } | null>(null);
  const done = useRef(false);
  useEffect(() => {
    if (!enabled || done.current) return;
    const boxes = [...(list.current?.querySelectorAll('input') ?? [])];
    if (boxes.length === 0) return;
    if (!loaded) {
      if (!waiting.current) {
        waiting.current = { box: boxes[0], checked: boxes[0].checked };
        boxes[0].focus({ preventScroll: true });
      }
      return;
    }
    done.current = true;
    const first = waiting.current;
    const learnerMovedOn =
      first !== null && (document.activeElement !== first.box || first.box.checked !== first.checked);
    if (learnerMovedOn) return;
    const target = firstOther >= 0 ? boxes[firstOther] : undefined;
    const focused = target ? (boxes.slice(0, firstOther + 1).findLast((box) => !box.disabled) ?? boxes[0]) : boxes[0];
    focused.focus({ preventScroll: true });
    if (!target) return;
    const scroller = list.current?.parentElement;
    const row = target.closest('label');
    if (scroller && row) {
      const view = scroller.getBoundingClientRect();
      const box = row.getBoundingClientRect();
      if (box.top < view.top || box.bottom > view.bottom) {
        scroller.scrollBy({ top: box.top - view.top - (view.height - box.height) / 2 });
      }
    }
    focused.closest('label')?.scrollIntoView({ block: 'nearest' });
  });
}

/**
 * `renderedRows` leading rows skip `content-visibility: auto`, so the scroll to the first other card measures the rows
 * above it at full height. WebKit measured one at its 1.25rem placeholder and left that card below a 568 x 320 sheet.
 */
function CardGroup({
  label,
  cards,
  renderedRows = 0,
  picked,
  ratings,
  onToggle,
  children,
}: Choice & Readonly<{ label: string; cards: readonly DeckCard[]; renderedRows?: number; children?: ReactNode }>) {
  const room = MAX_PRACTICE_CARDS - picked.size;
  return (
    <fieldset aria-label={label} className="min-w-0">
      <div className={`card-selection-list ${bulkSelectionRows}`}>
        {cards.map((card, index) => (
          <PracticeCardRow
            key={card.id}
            card={card}
            rendered={index < renderedRows}
            rating={ratings.get(card.id)}
            checked={picked.has(card.id)}
            disabled={room <= 0 && !picked.has(card.id)}
            onToggle={onToggle}
          />
        ))}
      </div>
      {children}
    </fieldset>
  );
}

const PracticeCardRow = memo(function PracticeCardRow({
  card,
  rendered,
  rating,
  checked,
  disabled,
  onToggle,
}: Readonly<{
  card: DeckCard;
  rendered: boolean;
  rating?: PracticeSuggestion['rating'];
  checked: boolean;
  disabled: boolean;
  onToggle: (card: DeckCard, checked: boolean) => void;
}>) {
  const tag = rating && ratingTags[rating];
  return (
    <label
      data-picker-card={card.id}
      style={rendered ? { contentVisibility: 'visible' } : undefined}
      className={`${bulkSelectionRow} ${tag ? 'list-row-two-line' : ''} py-2 has-[input:disabled]:cursor-not-allowed has-[input:disabled]:opacity-50`}
    >
      <span className="flex min-w-0 flex-col items-start gap-2">
        <span className="min-w-0 wrap-anywhere">{card.question.trim() || 'Card without a question'}</span>
        {tag && <span className={`status-label ${tag.className}`}>{tag.label}</span>}
      </span>
      <SelectionCheckbox checked={checked} disabled={disabled} onChange={(value) => onToggle(card, value)} />
    </label>
  );
});
