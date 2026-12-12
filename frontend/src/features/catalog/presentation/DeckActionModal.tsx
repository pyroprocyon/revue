import { X } from 'lucide-react';
import { useContext, useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { glassOutlineSurface, secondaryButton } from '../../../shared/ui/buttonStyles';
import { InteractionPausedContext } from '../../../shared/ui/FocusRequestContext';
import { IconButton, roundIconButton } from '../../../shared/ui/IconButton';
import { NativeDialog } from '../../../shared/ui/NativeDialog';
import { openModalDialog } from '../../../shared/ui/openModalDialog';
import { useFocusWithoutPageScroll } from '../../../shared/ui/useFocusWithoutPageScroll';
import { useSoftwareKeyboard } from '../../../shared/ui/useSoftwareKeyboard';

const menuHeadingStyle = {
  collection:
    'deck-actions-heading flex min-w-0 items-center justify-between gap-2 rounded-control border px-[12px] py-2.5',
  card: 'deck-actions-heading flex items-start justify-between gap-3 rounded-inset border p-3',
  addCards: 'flex items-center justify-between gap-2 pb-2 pl-2',
};

const menuRow = 'pressable flex min-h-target items-center px-3';
const compactMenuRow = `${menuRow} gap-2 text-start text-label font-semibold`;

export const deckActionMenuRow = {
  collection: `${menuRow} w-full gap-2.5 rounded-inset py-2 text-left text-body font-medium hover:bg-accent-soft`,
  card: `${compactMenuRow} rounded-control`,
  addCards: `${compactMenuRow} rounded-inset`,
};

export const deckActionMenuDivider = 'mt-1 border-t border-line';

export function DeckActionModal({
  headingId,
  descriptionId,
  view,
  onBack,
  saved = false,
  children,
}: Readonly<{
  headingId: string;
  descriptionId?: string;
  view: string;
  onBack: () => void;
  saved?: boolean;
  children: ReactNode;
}>) {
  const dialog = useRef<HTMLDialogElement>(null);
  const keyboard = useSoftwareKeyboard(dialog);
  useFocusWithoutPageScroll(dialog);
  const paused = useContext(InteractionPausedContext);
  const menuWidth = view === 'select' ? 'max-w-2xl' : 'max-w-[26rem]';
  const frame =
    view === 'confirm'
      ? 'dialog-frame'
      : `m-auto overflow-auto overscroll-contain rounded-card border border-line bg-surface p-compact-gutter text-ink shadow-card backdrop:bg-scrim/25 ${menuWidth}`;

  useLayoutEffect(() => {
    const element = dialog.current;
    return () => element?.close();
  }, []);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (paused) {
      element.close();
      return;
    }
    openModalDialog(element);
    const target = element.querySelector<HTMLElement>('[data-deck-dialog-focus]');
    target?.focus({ preventScroll: true });
    if (!target || document.activeElement !== element) return;

    // WebKit can briefly leave focus on the dialog when it opens over a card screen.
    const frame = requestAnimationFrame(() => {
      if (element.open && document.activeElement === element) target.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [paused, view]);

  return (
    <NativeDialog
      ref={dialog}
      aria-labelledby={headingId}
      aria-describedby={descriptionId}
      tabIndex={-1}
      data-saved-reviewers={saved || undefined}
      data-action-view={view}
      data-action-menu={view === 'menu' || view === 'loading' || undefined}
      data-keyboard-open={keyboard ? '' : undefined}
      style={
        keyboard
          ? ({
              '--keyboard-viewport-top': `${keyboard.top}px`,
              '--keyboard-viewport-height': `${keyboard.height}px`,
            } as CSSProperties)
          : undefined
      }
      onDismiss={(event) => {
        if (event.target === event.currentTarget) onBack();
      }}
      className={`deck-actions-dialog outline-none ${frame}`}
    >
      {children}
    </NativeDialog>
  );
}

export function DeckActionLoading({
  title,
  message,
  help,
  onClose,
  saved,
  wrapTitle = true,
}: Readonly<{
  title: string;
  message: string;
  help?: string;
  onClose: () => void;
  saved?: boolean;
  wrapTitle?: boolean;
}>) {
  const headingId = useId();
  return (
    <DeckActionModal headingId={headingId} view="loading" onBack={onClose} saved={saved}>
      <h2 id={headingId} className={`text-section font-bold ${wrapTitle ? 'wrap-anywhere' : ''}`}>
        {title}
      </h2>
      <output className="mt-2 block text-body text-muted">{message}</output>
      {help && <p className="mt-1 text-support text-muted">{help}</p>}
      <button type="button" className={`${secondaryButton} mt-4`} data-deck-dialog-focus="" onClick={onClose}>
        Close
      </button>
    </DeckActionModal>
  );
}

export function DeckActionMenuHeading({
  layout,
  closeLabel,
  onClose,
  children,
}: Readonly<{
  layout: keyof typeof menuHeadingStyle;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}>) {
  const Heading = layout === 'collection' ? 'header' : 'div';

  return (
    <Heading className={menuHeadingStyle[layout]}>
      {children}
      <DeckActionCloseButton label={closeLabel} onClose={onClose} />
    </Heading>
  );
}

export function DeckActionCloseButton({
  label,
  onClose,
  quiet,
}: Readonly<{ label: string; onClose: () => void; quiet?: boolean }>) {
  const style = quiet ? '-m-[2px] text-ink' : `${glassOutlineSurface} border text-accent-strong`;
  const icon = <X aria-hidden="true" className="size-[min(1rem,24px)]" />;
  return (
    <IconButton
      label={label}
      data-deck-dialog-focus=""
      onClick={onClose}
      className={`${roundIconButton} size-target-fixed shrink-0 ${style}`}
    >
      {quiet ? (
        <span className={`${glassOutlineSurface} grid size-[34px] place-items-center rounded-full border`}>{icon}</span>
      ) : (
        icon
      )}
    </IconButton>
  );
}
