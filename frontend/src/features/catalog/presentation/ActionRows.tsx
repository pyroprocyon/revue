import { ChevronRight, type LucideIcon } from 'lucide-react';
import { useId, type KeyboardEventHandler, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { RouteState } from '../../../shared/navigation/routeState';

type RowText = Readonly<{ icon: LucideIcon; label: string; hint?: string }>;
type RowKeys = Readonly<{ onKeyDown?: KeyboardEventHandler }>;

export function ActionGroup({ disabled, children }: Readonly<{ disabled?: boolean; children: ReactNode }>) {
  return (
    <fieldset disabled={disabled} className="action-group">
      {children}
    </fieldset>
  );
}

export function ActionRow({
  onClick,
  destructive = false,
  opensDialog = false,
  onKeyDown,
  ...text
}: RowText & RowKeys & Readonly<{ onClick: () => void; destructive?: boolean; opensDialog?: boolean }>) {
  const ids = useRowIds(text.hint);
  return (
    <button
      type="button"
      {...ids.name}
      aria-haspopup={opensDialog ? 'dialog' : undefined}
      className={`${rowClass(text.hint)} ${destructive ? 'text-destructive' : ''}`}
      onClick={onClick}
      onKeyDown={onKeyDown}
    >
      <RowContent {...text} {...ids} />
    </button>
  );
}

export function ActionRowLink({
  to,
  state,
  onKeyDown,
  ...text
}: RowText & RowKeys & Readonly<{ to: string; state?: RouteState }>) {
  const ids = useRowIds(text.hint);
  return (
    <Link to={to} state={state} {...ids.name} className={rowClass(text.hint)} onKeyDown={onKeyDown}>
      <RowContent {...text} {...ids} />
      <ChevronRight aria-hidden="true" className="ms-auto size-[min(1.25rem,20px)] shrink-0 text-muted" />
    </Link>
  );
}

const rowClass = (hint?: string) => (hint ? 'action-row list-row-two-line' : 'action-row');

function useRowIds(hint?: string) {
  const labelId = useId();
  const hintId = `${labelId}-hint`;
  return { labelId, hintId, name: hint ? { 'aria-labelledby': labelId, 'aria-describedby': hintId } : {} };
}

function RowContent({
  icon: Icon,
  label,
  hint,
  labelId,
  hintId,
}: RowText & Readonly<{ labelId: string; hintId: string }>) {
  return (
    <>
      <Icon aria-hidden="true" className="size-[min(1.5rem,24px)] shrink-0" />
      <span className="grid min-w-0 gap-0.5 wrap-anywhere">
        <span id={labelId}>{label}</span>
        {hint && (
          <span id={hintId} className="text-label font-normal text-muted">
            {hint}
          </span>
        )}
      </span>
    </>
  );
}
