import type { ReactNode } from 'react';

export const readingColumn = 'page-gutters reading-column mx-auto w-full max-w-page';
export const headerRow = 'flex shrink-0 flex-wrap items-center gap-x-3';
export const readingHeader = `${readingColumn} ${headerRow}`;
export const publicPageColumn = 'public-page-column page-gutters';
export const pageTitle = 'text-title font-bold tracking-title';

export function SkipToContent() {
  return (
    <a
      href="#main-content"
      className="sr-only rounded-full bg-accent-fill px-4 py-3 text-on-accent focus-visible:not-sr-only focus-visible:fixed focus-visible:top-[max(0.5rem,var(--phone-edge-gutter))] focus-visible:left-[max(0.5rem,var(--phone-edge-gutter))] focus-visible:z-(--layer-system) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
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
