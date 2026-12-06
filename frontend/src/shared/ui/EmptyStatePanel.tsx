import type { ReactNode } from 'react';

type EmptyStatePanelProps = {
  as?: 'div' | 'li';
  title?: string;
  description: string;
  actions?: ReactNode;
  className?: string;
};

const promptLayout = 'flex flex-wrap items-center justify-between border border-line p-compact-gutter sm:p-6';
const noticeLayout =
  'grid w-full max-w-[40rem] p-5 shadow-card @min-[32rem]:grid-cols-[minmax(0,1fr)_auto] @min-[32rem]:items-center';

export function EmptyStatePanel({
  as: Panel = 'div',
  title,
  description,
  actions,
  className = '',
}: Readonly<EmptyStatePanelProps>) {
  return (
    <Panel className={`gap-4 rounded-card bg-surface ${title ? noticeLayout : promptLayout} ${className}`}>
      {title ? (
        <>
          <div className="grid min-w-0 gap-1">
            <h2 className="text-body font-bold text-ink">{title}</h2>
            <p className={`text-support wrap-anywhere text-muted ${actions ? 'line-clamp-2' : ''}`}>{description}</p>
          </div>
          {actions ? (
            <div className="flex flex-wrap gap-2 border-t border-line pt-3 @min-[32rem]:border-t-0 @min-[32rem]:pt-0">
              {actions}
            </div>
          ) : null}
        </>
      ) : (
        <>
          <p className="text-body text-muted">{description}</p>
          {actions}
        </>
      )}
    </Panel>
  );
}
