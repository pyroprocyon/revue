import { Trash2 } from 'lucide-react';
import { useId, type KeyboardEventHandler, type ReactNode } from 'react';
import { Link } from 'react-router';
import { RECENTLY_DELETED_PATH } from '../../../shared/navigation/paths';
import { neutralGlassSurface } from '../../../shared/ui/buttonStyles';
import { PinnedFill } from '../../../shared/ui/PinnedFill';

export function LibraryRecoveryLink({ onKeyDown }: Readonly<{ onKeyDown?: KeyboardEventHandler<HTMLAnchorElement> }>) {
  const labelId = useId();
  const hintId = `${labelId}-hint`;
  return (
    <Link
      to={RECENTLY_DELETED_PATH}
      className="library-recovery-link library-recovery-menu-link pressable"
      aria-labelledby={labelId}
      aria-describedby={hintId}
      onKeyDown={onKeyDown}
    >
      <span aria-hidden="true" className="library-recovery-icon">
        <Trash2 className="size-4" />
      </span>
      <span className="grid min-w-0 gap-0.5 wrap-anywhere">
        <span id={labelId}>Recently deleted</span>
        <span id={hintId} className="library-recovery-hint">
          Restore within 24 hours
        </span>
      </span>
    </Link>
  );
}

export function LibraryRecoveryButton() {
  return (
    <Link
      to={RECENTLY_DELETED_PATH}
      className={`library-recovery-link library-recovery-button pressable ${neutralGlassSurface} rounded-full px-4`}
    >
      <Trash2 aria-hidden="true" className="size-5 shrink-0" />
      <span>Recently deleted</span>
    </Link>
  );
}

export function LibrarySearchRow({ children }: Readonly<{ children?: ReactNode }>) {
  return (
    <div className="library-search-row">
      {children && <div className="library-search-controls">{children}</div>}
      <PinnedFill />
    </div>
  );
}
