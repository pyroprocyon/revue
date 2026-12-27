import type { MouseEvent, ReactNode } from 'react';

export const readingColumn = 'page-gutters reading-column mx-auto w-full max-w-page';
export const headerRow = 'flex shrink-0 flex-wrap items-center gap-x-3';
export const readingHeader = `${readingColumn} ${headerRow}`;
export const publicPageColumn = 'public-page-column page-gutters';
export const titleBesideCard =
  'w-full max-w-(--public-reading-width) lg:grid lg:max-w-none lg:grid-cols-[minmax(14rem,1fr)_minmax(0,var(--public-reading-width))] lg:items-start lg:gap-x-10 xl:grid-cols-[20rem_minmax(0,1fr)] xl:gap-x-16';
export const pageTitle = 'text-title font-bold tracking-title';

// Following the link itself would add a history entry without the route state, and Back controls read that state.
function moveToContent(event: MouseEvent) {
  const content = document.getElementById('main-content');
  if (!content) return;
  event.preventDefault();
  content.focus({ preventScroll: true });
  content.scrollIntoView();
}

export function SkipToContent() {
  return (
    <a
      href="#main-content"
      onClick={moveToContent}
      className="sr-only rounded-full bg-accent-fill px-4 py-3 text-on-accent focus-visible:not-sr-only focus-visible:fixed focus-visible:top-[max(0.5rem,var(--phone-edge-gutter))] focus-visible:left-[max(0.5rem,var(--phone-edge-gutter))] focus-visible:z-(--layer-system) focus-visible:focus-ring"
    >
      Skip to content
    </a>
  );
}

/** Full-width stacked buttons on phones, side by side when their labels fit. */
export function ButtonRow({ children, className = '' }: Readonly<{ children: ReactNode; className?: string }>) {
  return (
    <div className={`grid gap-3 sm:flex sm:flex-wrap sm:items-center sm:justify-end ${className}`}>{children}</div>
  );
}
