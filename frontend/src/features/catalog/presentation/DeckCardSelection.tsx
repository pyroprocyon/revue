import { useCallback, useEffect, useRef, useState } from 'react';
import type { DeckCard, DeckCardQuery } from '../application/decks';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { isTextEntryField } from '../../../shared/ui/textEntryField';
import { BulkSelectionLayout } from './BulkSelectionParts';
import {
  CardPickerSearch,
  CardPickerStatus,
  HiddenPicksNote,
  MoreCardsButton,
  recoverListFocus,
  usePicksOutsideList,
  useShowMoreCards,
  type Picks,
} from './CardPickerParts';
import { CardSelectionRows, type CardSelectionProps } from './CardSelectionRows';
import { useDeckCards, useSearchesLoadedCards } from './useDecks';

const MAX_CARDS_WITHOUT_SEARCH = 6;

/** Another tab can edit or delete a picked card, and the server refuses to delete a card that changed since it was read. */
function picksAfterRefresh(picked: Picks, loaded: readonly DeckCard[], holdsWholeDeck: boolean): Picks {
  const current = new Map(loaded.map((card) => [card.id, card]));
  const next = new Map<string, DeckCard>();
  let changed = false;
  for (const [id, card] of picked) {
    const latest = current.get(id);
    const gone = holdsWholeDeck && !latest;
    const edited = latest && latest.contentVersion > card.contentVersion;
    if (gone || edited) changed = true;
    if (!gone) next.set(id, edited ? latest : card);
  }
  return changed ? next : picked;
}

/** Delete hides behind the software keyboard, so a choice that ends the typing closes the keyboard. */
function closeSoftwareKeyboard() {
  const focused = document.activeElement;
  if (isTextEntryField(focused) && focused.closest('[data-keyboard-open]')) focused.blur();
}

export function DeckCardSelection({
  titleId,
  username,
  deckId,
  cardCount,
  shownCards,
  picked,
  onPick,
  onPickedChange,
  onClose,
  actions,
}: CardSelectionProps<DeckCard> &
  Readonly<{ username: string; deckId: string; cardCount: number; shownCards: DeckCardQuery }>) {
  const shownTerm = shownCards.search ?? '';
  const [term, setTerm] = useState(shownTerm);
  const cards = useDeckCards(username, deckId, term === shownTerm ? shownCards : { search: term }, {
    reuseLoaded: true,
  });
  const searchesLoadedCards = useSearchesLoadedCards(deckKeys.cardPage, username, deckId);
  const list = useRef<HTMLFieldSetElement>(null);
  const more = useShowMoreCards(cards, list, () => false);
  const pages = cards.data?.pages;
  const loaded = pages?.flatMap((page) => page.items) ?? [];
  const listsPartOfDeck = more !== null || Boolean(shownCards.after && term === shownTerm);
  const holdsWholeDeck = Boolean(pages) && !cards.isFetching && !listsPartOfDeck && term === '';
  const shownIds = new Set(loaded.map(({ id }) => id));
  const { keptRows, hiddenCount } = usePicksOutsideList(picked, shownIds, term, holdsWholeDeck);
  const rows = [...keptRows, ...loaded];
  const searchable = cardCount > MAX_CARDS_WITHOUT_SEARCH || shownTerm !== '';

  useEffect(() => {
    if (!pages) return;
    const items = pages.flatMap((page) => page.items);
    const next = picksAfterRefresh(picked, items, holdsWholeDeck);
    if (next === picked) return;
    onPickedChange(next);
    if (next.size < picked.size) recoverListFocus(list.current);
  }, [holdsWholeDeck, onPickedChange, pages, picked]);

  const pick = useCallback(
    (card: DeckCard, checked: boolean) => {
      closeSoftwareKeyboard();
      onPick(card, checked);
    },
    [onPick],
  );

  function changePicks(next: Picks) {
    closeSoftwareKeyboard();
    onPickedChange(next);
  }

  return (
    <BulkSelectionLayout
      headingId={titleId}
      title="Select cards"
      selectedCount={picked.size}
      totalCount={pages?.[0]?.deck.cardCount ?? cardCount}
      closeLabel="Close selection"
      onClose={onClose}
      steadyHeight={searchable}
      description={
        searchable && (
          <CardPickerSearch
            initialTerm={shownTerm}
            searchesLoadedCards={searchesLoadedCards}
            onSearch={setTerm}
            onSubmit={closeSoftwareKeyboard}
          />
        )
      }
      belowList={<HiddenPicksNote count={hiddenCount} />}
      actions={actions}
    >
      <CardSelectionRows
        titleId={titleId}
        cards={rows}
        scope={listsPartOfDeck ? 'loaded' : undefined}
        matchingOnly={term !== ''}
        picked={picked}
        onPick={pick}
        onPickedChange={changePicks}
        listRef={list}
      />
      {more && (
        <div className="border-t border-line">
          <MoreCardsButton {...more} />
        </div>
      )}
      <CardPickerStatus list={list} cards={cards} term={term} empty={rows.length === 0} />
    </BulkSelectionLayout>
  );
}
