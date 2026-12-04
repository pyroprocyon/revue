import { Trash2 } from 'lucide-react';
import { useId, type KeyboardEventHandler, type ReactNode } from 'react';
import { Link } from 'react-router';
import { RECENTLY_DELETED_PATH } from '../../../shared/navigation/paths';

export function LibraryRecoveryLink({
  inMenu = false,
  onKeyDown,
}: Readonly<{ inMenu?: boolean; onKeyDown?: KeyboardEventHandler<HTMLAnchorElement> }>) {
  const labelId = useId();
  const hintId = `${labelId}-hint`;
  return (
    <Link
      to={RECENTLY_DELETED_PATH}
      className={`library-recovery-link pressable ${inMenu ? 'library-recovery-menu-link' : 'library-recovery-shortcut'}`}
      aria-labelledby={labelId}
      aria-describedby={inMenu ? hintId : undefined}
      onKeyDown={onKeyDown}
    >
      <span aria-hidden="true" className="library-recovery-icon">
        <Trash2 className="size-4" />
      </span>
      <span className="grid min-w-0 gap-0.5 wrap-anywhere">
        <span id={labelId}>Recently deleted</span>
        {inMenu && (
          <span id={hintId} className="library-recovery-hint">
            Restore within 24 hours
          </span>
        )}
      </span>
    </Link>
  );
}

export function LibrarySearchRow({ children }: Readonly<{ children?: ReactNode }>) {
  return (
    <div className="library-search-row">
      {children && <div className="library-search-controls">{children}</div>}
      <LibraryRecoveryLink />
    </div>
  );
}
