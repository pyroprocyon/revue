import { X } from 'lucide-react';
import { useContext, useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { glassOutlineSurface, secondaryButton } from '../../../shared/ui/buttonStyles';
import { InteractionPausedContext } from '../../../shared/ui/FocusRequestContext';
import { IconButton, roundIconButton } from '../../../shared/ui/IconButton';
import { NativeDialog } from '../../../shared/ui/NativeDialog';
import { openAfterPrompt, openModalDialog } from '../../../shared/ui/openModalDialog';
import { useFocusWithoutPageScroll } from '../../../shared/ui/useFocusWithoutPageScroll';
import { useSoftwareKeyboard } from '../../../shared/ui/useSoftwareKeyboard';
import { savesInside, useActionSheet } from './useActionSheet';

export function DeckActionModal({
  headingId,
  descriptionId,
  view,
  onBack,
  onCloseGesture,
  saving = false,
  saved = false,
  discardPrompt = false,
  children,
}: Readonly<{
  headingId: string;
  descriptionId?: string;
  view: string;
  onBack: () => void;
  onCloseGesture?: () => void;
  saving?: boolean;
  saved?: boolean;
  discardPrompt?: boolean;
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
    if (!element) return;
    if (paused) {
      element.close();
      return;
    }
    let frame = 0;
    // The session check closes every dialog, and turning a phone moves settings into a sheet. Either can open this
    // dialog while a discard prompt is showing.
    const findPrompt = () =>
      discardPrompt || element.open
        ? null
        : document.querySelector<HTMLDialogElement>('dialog[open][data-discard-prompt]');
    const stopWaiting = openAfterPrompt(findPrompt, () => {
      openModalDialog(element);
      const target = element.querySelector<HTMLElement>('[data-deck-dialog-focus]');
      target?.focus({ preventScroll: true });
      if (!target || document.activeElement !== element) return;

      // WebKit can briefly leave focus on the dialog when it opens over a card screen.
      frame = requestAnimationFrame(() => {
        if (element.open && document.activeElement === element) target.focus({ preventScroll: true });
      });
    });
    return () => {
      stopWaiting();
      cancelAnimationFrame(frame);
    };
  }, [paused, view, discardPrompt]);

  useActionSheet(dialog, { view, onCloseGesture: saving ? undefined : onCloseGesture });

  return (
    <NativeDialog
      ref={dialog}
      aria-labelledby={headingId}
      aria-describedby={descriptionId}
      tabIndex={-1}
      data-discard-prompt={discardPrompt || undefined}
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
        if (event.target === event.currentTarget && !savesInside(event.currentTarget)) onBack();
      }}
      className={`deck-actions-dialog outline-none ${frame}`}
    >
      {children}
    </NativeDialog>
  );
}

/** For a button that its own action removes. Focus moves to the dialog's first choice instead of the page. */
export function focusDialogStart(button: HTMLButtonElement) {
  button.closest('dialog')?.querySelector<HTMLElement>('[data-deck-dialog-focus]')?.focus({ preventScroll: true });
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
    <DeckActionModal headingId={headingId} view="loading" onBack={onClose} onCloseGesture={onClose} saved={saved}>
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
  headingId,
  title,
  detail,
  closeLabel,
  onClose,
}: Readonly<{
  headingId: string;
  title: string;
  detail?: string;
  closeLabel: string;
  onClose: () => void;
}>) {
  return (
    <header className="flex items-center justify-between gap-3 pb-2 pl-2">
      <div className="min-w-0">
        <h2 id={headingId} className="text-body font-bold tracking-tight wrap-anywhere">
          {title}
        </h2>
        {detail && <p className="text-support text-muted">{detail}</p>}
      </div>
      <DeckActionCloseButton label={closeLabel} onClose={onClose} />
    </header>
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
