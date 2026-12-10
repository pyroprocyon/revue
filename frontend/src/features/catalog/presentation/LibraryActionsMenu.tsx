import { Ellipsis } from 'lucide-react';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { IconButton, roundIconButton } from '../../../shared/ui/IconButton';
import { iconButtonSize, neutralGlassSurface } from '../../../shared/ui/buttonStyles';
import { useCloseWhenOutside } from '../../../shared/ui/useCloseWhenOutside';
import { LibraryRecoveryLink } from './LibraryRecoveryLink';

export function LibraryActionsMenu() {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useCloseWhenOutside(open, menu, setOpen);

  function closeOnEscape(event: KeyboardEvent) {
    if (!open || event.key !== 'Escape') return;
    event.preventDefault();
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div className="relative @min-[40rem]/workspace:hidden" ref={menu}>
      <IconButton
        label="Library actions"
        ref={trigger}
        className={`library-actions-trigger ${roundIconButton} ${iconButtonSize} ${neutralGlassSurface} text-accent`}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        onKeyDown={closeOnEscape}
      >
        <Ellipsis aria-hidden="true" className="size-5" />
      </IconButton>
      <div id={id} hidden={!open} className="library-actions-menu">
        <LibraryRecoveryLink inMenu onKeyDown={closeOnEscape} />
      </div>
    </div>
  );
}
