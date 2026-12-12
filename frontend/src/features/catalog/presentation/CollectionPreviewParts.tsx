import type { CollectionLinkItem } from './collectionItem';

export function CollectionTitle({
  as: Heading = 'h3',
  title,
  stack = false,
}: Readonly<{ as?: 'h2' | 'h3'; title: string; stack?: boolean }>) {
  return (
    <Heading
      className={
        stack
          ? 'deck-carousel-title text-section font-bold tracking-tight wrap-anywhere @max-[24rem]:text-body'
          : 'text-section leading-snug font-bold tracking-tight text-balance wrap-anywhere'
      }
    >
      {title}
    </Heading>
  );
}

export function CollectionMetadata({
  item,
  id,
  stack = false,
  due = 0,
}: Readonly<{
  item: Pick<CollectionLinkItem, 'countLabel' | 'archived' | 'inLibrary'>;
  id: string;
  stack?: boolean;
  due?: number;
}>) {
  const count = (
    <>
      {item.countLabel}
      {due > 0 && <span className="sr-only">, {due} due</span>}
      {item.archived && <span className="sr-only">, paused</span>}
    </>
  );
  const badge = item.inLibrary && <span className="collection-saved-badge">Saved</span>;
  return stack ? (
    <p id={id} className="mt-1 flex w-full flex-wrap items-center gap-x-2 gap-y-1 text-support text-muted">
      {count}
      {badge}
    </p>
  ) : (
    <div id={id} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <p className={`collection-count text-support font-medium ${item.archived ? 'text-muted' : 'text-accent-strong'}`}>
        {count}
      </p>
      {badge}
    </div>
  );
}

export function LinkedRowText({
  title,
  description,
  descriptionId,
  settings = false,
}: Readonly<{ title: string; description: string; descriptionId?: string; settings?: boolean }>) {
  return (
    <span className={settings ? 'min-w-0 wrap-anywhere' : 'min-w-0 flex-1'}>
      <span className={settings ? 'block text-label font-bold' : 'block text-section font-extrabold tracking-tight'}>
        {title}
      </span>
      <span
        id={descriptionId}
        className={settings ? 'mt-0.5 block text-support text-muted' : 'mt-1 block text-body text-muted'}
      >
        {description}
      </span>
    </span>
  );
}

const MOST_DUE_SHOWN = 99;

export function DueCountBadge({ due }: Readonly<{ due: number }>) {
  if (due === 0) return null;
  return (
    <span aria-hidden="true" className="collection-due-badge">
      {due > MOST_DUE_SHOWN ? `${MOST_DUE_SHOWN}+` : due}
    </span>
  );
}
