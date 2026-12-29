import './collection-layout.css';
import { ChevronRight } from 'lucide-react';
import { memo, useId, useLayoutEffect, useRef, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { Link } from 'react-router';
import { deckCollectionLink, type CollectionItem, type CollectionLinkItem } from './collectionItem';
import { CollectionMoreButton } from './CollectionMoreButton';
import { CollectionMetadata, CollectionTitle, DueCountBadge } from './CollectionPreviewParts';
import { useCollectionLayoutVisible } from './useCollectionLayoutVisible';
import { useDueCount } from '../../../shared/product/dueCounts';

type OpenCollection = (event: MouseEvent<HTMLAnchorElement>) => void;
export type OpenCollectionActions = (id: string, button: HTMLElement) => void;
const collectionLabels = { subjects: 'Subjects', topics: 'Topics' };
const PREFETCH_MARGIN = '0px 0px 240px';

export function CollectionGrid({
  decks,
  onOpen,
  onOpenActions,
}: Readonly<{
  decks: readonly CollectionItem[];
  onOpen: OpenCollection;
  onOpenActions: OpenCollectionActions;
}>) {
  return <CollectionTiles items={decks.map(deckCollectionLink)} onOpen={onOpen} onOpenActions={onOpenActions} />;
}

export function CollectionTiles({
  items,
  onOpen,
  kind,
  focusId,
  onRestoreFocus,
  onNearEnd,
  onOpenActions,
  alwaysShown = false,
}: Readonly<{
  items: readonly CollectionLinkItem[];
  onOpen: OpenCollection;
  kind?: 'subjects' | 'topics';
  focusId?: string;
  onRestoreFocus?: (link: HTMLAnchorElement) => void;
  onNearEnd?: () => void;
  onOpenActions?: OpenCollectionActions;
  alwaysShown?: boolean;
}>) {
  const grid = useRef<HTMLUListElement>(null);
  const toFocus = useRef<HTMLAnchorElement>(null);
  const visible = useCollectionLayoutVisible(grid);
  useLayoutEffect(() => {
    if (!visible || !focusId || !toFocus.current) return;
    if (onRestoreFocus) onRestoreFocus(toFocus.current);
    else toFocus.current.focus();
  }, [visible, focusId, onRestoreFocus]);
  const lastItemId = items.at(-1)?.id;
  useLayoutEffect(() => {
    const lastTile = grid.current?.lastElementChild;
    if (!visible || !lastTile || !onNearEnd) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) onNearEnd();
      },
      { rootMargin: PREFETCH_MARGIN },
    );
    observer.observe(lastTile);
    return () => observer.disconnect();
  }, [visible, lastItemId, onNearEnd]);
  return (
    <ul
      ref={grid}
      aria-label={kind && collectionLabels[kind]}
      className={`collection-grid auto-rows-fr gap-4 ${alwaysShown ? 'grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]' : 'hidden grid-cols-2 @min-[40rem]/workspace:grid @min-[80rem]/workspace:grid-cols-3'}`}
    >
      {visible &&
        items.map((item) => (
          <CollectionTile
            key={item.id}
            item={item}
            kind={kind}
            linkRef={item.id === focusId ? toFocus : undefined}
            onOpen={onOpen}
            onOpenActions={onOpenActions}
          />
        ))}
    </ul>
  );
}

const CollectionTile = memo(function CollectionTile({
  item,
  onOpen,
  kind,
  linkRef,
  onOpenActions,
}: Readonly<{
  item: CollectionLinkItem;
  onOpen: OpenCollection;
  kind?: 'subjects' | 'topics';
  linkRef?: RefObject<HTMLAnchorElement | null>;
  onOpenActions?: OpenCollectionActions;
}>) {
  const countId = useId();
  const due = useDueCount(item.topic);
  return (
    <li className={`min-w-0 ${onOpenActions ? 'relative' : ''}`}>
      <Link
        ref={linkRef}
        to={item.to}
        state={item.state}
        aria-label={`Open ${item.title}`}
        aria-describedby={countId}
        data-library-deck={item.id}
        data-saved={item.saved ? '' : undefined}
        onClick={onOpen}
        className={`pressable flex h-full min-h-24 min-w-0 flex-col justify-between gap-3 rounded-control px-5 py-4 ${item.archived ? 'bg-subtle text-muted' : 'pearl-tile pearl-card-tinted-wash'}`}
      >
        <DueBadge due={due}>{item.icon}</DueBadge>
        <CollectionTitle as={kind ? 'h2' : 'h3'} title={item.title} />
        <div className="flex items-center justify-between gap-2">
          <CollectionMetadata item={item} id={countId} due={due} />
          <ChevronRight aria-hidden="true" className="collection-arrow size-5 shrink-0 text-accent" />
        </div>
      </Link>
      {onOpenActions && <CollectionMoreButton title={item.title} onOpen={(button) => onOpenActions(item.id, button)} />}
    </li>
  );
});

function DueBadge({ due, children }: Readonly<{ due: number; children: ReactNode }>) {
  if (due === 0) return children;
  return (
    <span className="relative self-start">
      {children}
      <DueCountBadge due={due} />
    </span>
  );
}
