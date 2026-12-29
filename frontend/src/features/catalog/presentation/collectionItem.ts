import { createElement, type ReactNode } from 'react';
import { CollectionIcon } from '../../../shared/ui/CollectionIcon';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import type { Deck } from '../application/decks';
import { deckPath, reviewTopic } from '../../../shared/navigation/paths';
import type { RouteState } from '../../../shared/navigation/routeState';

export type CollectionItem = Pick<Deck, 'id' | 'title' | 'cardCount'> & { archived?: boolean; savedSetPath?: string };

export function collectionItemPath(item: CollectionItem) {
  return item.savedSetPath ?? deckPath(item.id);
}

export function collectionKind(item: CollectionItem) {
  if (item.archived) return 'paused';
  return item.savedSetPath ? 'saved' : 'personal';
}

export type CollectionLinkItem = {
  id: string;
  title: string;
  to: string;
  state?: RouteState;
  countLabel: string;
  icon: ReactNode;
  archived?: boolean;
  saved?: boolean;
  inLibrary?: boolean;
  topic?: string;
};

const linksByDeck = new WeakMap<CollectionItem, CollectionLinkItem>();

/** One deck keeps one link object, so a memoized tile re-renders only when its deck changes. */
export function deckCollectionLink(deck: CollectionItem): CollectionLinkItem {
  const known = linksByDeck.get(deck);
  if (known) return known;
  const link = {
    id: deck.id,
    title: deck.title,
    to: collectionItemPath(deck),
    countLabel: cardCountLabel(deck.cardCount),
    icon: createElement(CollectionIcon, { kind: collectionKind(deck) }),
    archived: deck.archived,
    saved: Boolean(deck.savedSetPath),
    topic: reviewTopic(deck.savedSetPath ? 'set' : 'deck', deck.id),
  };
  linksByDeck.set(deck, link);
  return link;
}
