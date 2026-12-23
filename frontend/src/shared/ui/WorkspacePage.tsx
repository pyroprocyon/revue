import { pageTitle } from './LayoutParts';
import { useCallback, type ReactNode, type Ref } from 'react';
import { useFocusOnMount } from './useFocusOnMount';
import { assignRef } from './assignRef';
import { PinnedFill } from './PinnedFill';
import { SteadyHeight } from './SteadyHeight';

type WorkspacePageProps = {
  title?: string;
  className?: string;
  headingId?: string;
  headingIcon?: ReactNode;
  aboveTitle?: ReactNode;
  subtitle?: ReactNode;
  status?: ReactNode;
  headingAction?: ReactNode;
  headerClassName?: string;
  headerRef?: Ref<HTMLDivElement>;
  headerControls?: ReactNode;
  pinnedHeader?: boolean;
  focusHeading?: boolean;
  steadyHeight?: boolean;
  children: ReactNode;
};

/** Shared heading rhythm and route-entry focus for workspace destinations. */
export function WorkspacePage({
  title,
  className = '',
  headingId,
  headingIcon,
  aboveTitle,
  subtitle,
  status,
  headingAction,
  headerClassName,
  headerRef,
  headerControls,
  pinnedHeader = false,
  focusHeading = true,
  steadyHeight = false,
  children,
}: Readonly<WorkspacePageProps>) {
  const headingFocus = useFocusOnMount<HTMLHeadingElement>(focusHeading);
  const header = usePinnedHeader(pinnedHeader, headerRef);
  const heading = (
    <h1
      {...headingFocus}
      id={headingId}
      className={`min-w-0 ${pageTitle} wrap-anywhere outline-none lg:text-title-lg ${headingIcon ? 'flex items-center gap-3' : ''}`}
    >
      {headingIcon}
      {headingIcon ? <span className="min-w-0 wrap-anywhere">{title}</span> : title}
    </h1>
  );
  return (
    <section className={`workspace-page ${pinnedHeader ? 'workspace-page-pinned' : ''} ${className}`}>
      {(title !== undefined || aboveTitle || headerControls) && (
        <div
          ref={header}
          className={headerClassName ? `workspace-page-header ${headerClassName}` : 'workspace-page-header'}
        >
          {aboveTitle}
          {title !== undefined && (
            <div
              className={`workspace-titlebar mb-4 flex flex-wrap justify-between gap-x-3 gap-y-2 sm:mb-8 ${subtitle ? 'items-end' : 'items-center'}`}
            >
              <div className={subtitle ? 'min-w-0' : 'contents'}>
                {heading}
                {subtitle ? (
                  <>
                    <p className="mt-1 text-label text-muted">{subtitle}</p>
                    {status && <div className="mt-2">{status}</div>}
                  </>
                ) : null}
              </div>
              {headingAction}
            </div>
          )}
          {headerControls}
          <PinnedFill />
        </div>
      )}
      {steadyHeight ? <SteadyHeight>{children}</SteadyHeight> : children}
    </section>
  );
}

const PINNED_BELOW_HEADER = '.library-search-row, .browse-subject-heading';
const PLACED_BY_HEADER_HEIGHT = `${PINNED_BELOW_HEADER}, .browse-subject-pane`;

function usePinnedHeader(pinned: boolean, headerRef: Ref<HTMLDivElement> | undefined) {
  return useCallback(
    (header: HTMLDivElement | null) => {
      assignRef(headerRef, header);
      const page = header?.parentElement;
      if (!pinned || !header || !page) return () => assignRef(headerRef, null);
      const root = document.documentElement;
      const rowsSetTheirOwnMargin = header.classList.contains('deck-heading');
      const measure = () => {
        // Every element inherits it, so setting it restyles the whole page: 6 ms on Today at 4x CPU, where nothing uses it.
        if (page.querySelector(PLACED_BY_HEADER_HEIGHT))
          page.style.setProperty('--workspace-page-header-height', `${header.offsetHeight}px`);
        const cardsHeader = page.querySelector<HTMLElement>('.deck-cards-header');
        if (cardsHeader) page.style.setProperty('--deck-cards-header-height', `${cardsHeader.offsetHeight}px`);
        if (!rowsSetTheirOwnMargin)
          root.style.scrollPaddingBlockStart = `${pinnedBottom([header, ...page.querySelectorAll<HTMLElement>(PINNED_BELOW_HEADER)])}px`;
      };
      measure();
      const resize = new ResizeObserver(measure);
      resize.observe(header);
      resize.observe(page);
      return () => {
        resize.disconnect();
        page.style.removeProperty('--workspace-page-header-height');
        page.style.removeProperty('--deck-cards-header-height');
        root.style.removeProperty('scroll-padding-block-start');
        assignRef(headerRef, null);
      };
    },
    [pinned, headerRef],
  );
}

function pinnedBottom(elements: readonly HTMLElement[]) {
  return Math.max(
    0,
    ...elements.map((element) => {
      const style = getComputedStyle(element);
      return style.position === 'sticky' ? Number.parseFloat(style.top) + element.offsetHeight : 0;
    }),
  );
}
