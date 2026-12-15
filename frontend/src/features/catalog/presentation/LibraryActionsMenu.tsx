import { Ellipsis, SquareCheck, Trash2 } from 'lucide-react';
import { useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { RECENTLY_DELETED_PATH } from '../../../shared/navigation/paths';
import { IconButton, roundIconButton } from '../../../shared/ui/IconButton';
import { iconButtonSize, neutralGlassSurface } from '../../../shared/ui/buttonStyles';
import { useCloseWhenOutside } from '../../../shared/ui/useCloseWhenOutside';
import { useWideLibrary } from '../../../shared/ui/useWideLibrary';
import { ActionGroup, ActionRow, ActionRowLink } from './ActionRows';
import { DeckActionMenuHeading, DeckActionModal } from './DeckActionModal';

type SelectAction = Readonly<{ label: string; hint: string; onSelect: () => void }>;

export type PageSelection = Readonly<{
  open: boolean;
  trigger: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}>;

export function LibraryActionsMenu({
  summary,
  selection,
  trigger,
}: Readonly<{
  summary?: string;
  selection?: SelectAction;
  trigger: RefObject<HTMLButtonElement | null>;
}>) {
  const [open, setOpen] = useState(false);
  const wide = useWideLibrary();
  const container = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const headingId = useId();
  const dropdown = open && wide;
  useCloseWhenOutside(dropdown, container, setOpen);

  function close() {
    setOpen(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }

  function closeOnEscape(event: KeyboardEvent) {
    if (!dropdown || event.key !== 'Escape') return;
    event.preventDefault();
    close();
  }

  const rows = (
    <>
      {selection && (
        <ActionRow
          icon={SquareCheck}
          label={selection.label}
          hint={selection.hint}
          opensDialog
          onKeyDown={closeOnEscape}
          onClick={() => {
            setOpen(false);
            selection.onSelect();
          }}
        />
      )}
      <ActionRowLink
        icon={Trash2}
        label="Recently deleted"
        hint="Restore within 24 hours"
        to={RECENTLY_DELETED_PATH}
        onKeyDown={closeOnEscape}
      />
    </>
  );

  return (
    <div className="relative" ref={container}>
      <IconButton
        label="Library actions"
        ref={trigger}
        className={`library-actions-trigger ${roundIconButton} ${iconButtonSize} ${neutralGlassSurface} text-accent`}
        aria-haspopup={wide ? undefined : 'dialog'}
        aria-expanded={wide ? open : undefined}
        aria-controls={wide ? menuId : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={closeOnEscape}
      >
        <Ellipsis aria-hidden="true" className="size-5" />
      </IconButton>
      {wide && (
        <div id={menuId} hidden={!open} className="library-actions-menu">
          {rows}
        </div>
      )}
      {open && !wide && (
        <DeckActionModal headingId={headingId} view="menu" onBack={close} onCloseGesture={close}>
          <DeckActionMenuHeading
            headingId={headingId}
            title="Library"
            detail={summary}
            closeLabel="Close Library actions"
            onClose={close}
          />
          <ActionGroup>{rows}</ActionGroup>
        </DeckActionModal>
      )}
    </div>
  );
}
