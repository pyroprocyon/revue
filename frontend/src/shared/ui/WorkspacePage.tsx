import { pageTitle } from './LayoutParts';
import type { ReactNode, Ref } from 'react';
import { useFocusOnMount } from './useFocusOnMount';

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
  focusHeading?: boolean;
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
  focusHeading = true,
  children,
}: Readonly<WorkspacePageProps>) {
  const headingFocus = useFocusOnMount<HTMLHeadingElement>(focusHeading);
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
    <section className={`workspace-page ${className}`}>
      {(title !== undefined || aboveTitle || headerControls) && (
        <div
          ref={headerRef}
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
                    <p className="mt-1 text-support text-muted">{subtitle}</p>
                    {status && <div className="mt-2">{status}</div>}
                  </>
                ) : null}
              </div>
              {headingAction}
            </div>
          )}
          {headerControls}
        </div>
      )}
      {children}
    </section>
  );
}
