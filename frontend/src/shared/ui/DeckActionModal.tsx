import { CloseButton } from './CloseButton';
import { useContext, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { secondaryButton } from './buttonStyles';
import { ButtonRow } from './LayoutParts';
import { InteractionPausedContext } from './FocusRequestContext';
import { NativeDialog } from './NativeDialog';
import { openAfterPrompt, openModalDialog } from './openModalDialog';
import { useFocusWithoutPageScroll } from './useFocusWithoutPageScroll';
import { isTextEntryField } from './textEntryField';
import { useSoftwareKeyboard } from './useSoftwareKeyboard';
import { revealFieldInSheet } from './useTouchFieldVisibility';
import { savesInside, useActionSheet } from './useActionSheet';

function frameStyle(view: string) {
  const width = view === 'select' || view === 'exams' ? 'max-w-2xl' : 'max-w-[26rem]';
  const frame =
    view === 'confirm'
      ? 'dialog-frame'
      : `m-auto overflow-auto overscroll-contain rounded-card border border-line bg-surface p-compact-gutter text-ink shadow-floating backdrop:bg-scrim/25 ${width}`;
  return `deck-actions-dialog outline-none ${frame}`;
}

/** A menu's sheet over a dimmed page, stopped while it slides in, only to look at. */
export function DeckActionMenuPicture({ children }: Readonly<{ children: ReactNode }>) {
  const scrim = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const stopHalfway = (element: HTMLElement | null, from: Keyframe, to: Keyframe) => {
      const animation = element?.animate([from, to], 1000);
      animation?.pause();
      if (animation) animation.currentTime = 500;
    };
    // The browser draws the buttons of a sheet in motion with other graphics programs, which only the scale brings up.
    stopHalfway(sheet.current, { transform: 'translateY(50%) scale(0.98)' }, { transform: 'none' });
    stopHalfway(scrim.current, { opacity: 0 }, { opacity: 1 });
  }, []);
  return (
    <>
      <div ref={scrim} className="action-sheet-leaving-scrim bg-scrim/25" />
      <div
        ref={sheet}
        data-action-view="menu"
        data-action-menu
        className={`action-sheet-leaving inset-0 h-fit ${frameStyle('menu')}`}
      >
        {children}
      </div>
    </>
  );
}

export function DeckActionModal({
  open = true,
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
  /** A closed sheet stays in the page, for content that must load before it shows. */
  open?: boolean;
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
  const closedByBrowser = useRef(false);
  const [reopened, setReopened] = useState(0);
  const keyboard = useSoftwareKeyboard(dialog);
  useFocusWithoutPageScroll(dialog);
  const keyboardHeight = keyboard?.height;
  // Only a new height can cover the field. iOS can also move the visible area while the learner scrolls the sheet.
  useLayoutEffect(() => {
    const field = document.activeElement;
    if (keyboardHeight !== undefined && isTextEntryField(field) && dialog.current?.contains(field))
      revealFieldInSheet(dialog.current, field);
  }, [keyboardHeight]);
  const paused = useContext(InteractionPausedContext);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (paused || !open) {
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
  }, [open, paused, view, discardPrompt, reopened]);

  useActionSheet(dialog, { open, view, onCloseGesture: saving ? undefined : onCloseGesture });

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
        // The browser closes the dialog itself on a second Back or Escape with no tap or typing between them.
        closedByBrowser.current = event.target === event.currentTarget && !event.cancelable;
        if (event.target === event.currentTarget && !savesInside(event.currentTarget)) onBack();
      }}
      onClose={() => {
        if (!closedByBrowser.current) return;
        closedByBrowser.current = false;
        setReopened((times) => times + 1);
      }}
      className={frameStyle(view)}
    >
      {children}
      {keyboardHeight !== undefined && <SheetBehindKeyboard visibleHeight={keyboardHeight} />}
    </NativeDialog>
  );
}

/** Safari on an iPhone ends a fixed sheet at the visible area, but still draws the page from there to the keyboard. */
function SheetBehindKeyboard({ visibleHeight }: Readonly<{ visibleHeight: number }>) {
  const fill = useRef<HTMLDivElement>(null);
  // No dependencies: iOS can move the page while the keyboard keeps its height, and that renders the sheet again.
  useLayoutEffect(() => {
    if (fill.current) fill.current.style.top = `${window.scrollY + visibleHeight}px`;
  });
  return createPortal(<div ref={fill} aria-hidden="true" className="sheet-behind-keyboard" />, document.body);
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
      {help && <p className="mt-1 text-label text-muted">{help}</p>}
      <ButtonRow className="mt-4">
        <button type="button" className={secondaryButton} data-deck-dialog-focus="" onClick={onClose}>
          Close
        </button>
      </ButtonRow>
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
  headingId?: string;
  title: string;
  detail?: ReactNode;
  closeLabel: string;
  onClose: () => void;
}>) {
  return (
    <header className="flex items-center justify-between gap-3 pb-2 pl-2">
      <div className="min-w-0">
        <h2 id={headingId} className="text-body font-bold tracking-tight wrap-anywhere">
          {title}
        </h2>
        {detail && <p className="text-label wrap-anywhere text-muted">{detail}</p>}
      </div>
      <DeckActionCloseButton label={closeLabel} onClose={onClose} />
    </header>
  );
}

export function DeckActionCloseButton({ label, onClose }: Readonly<{ label: string; onClose: () => void }>) {
  return <CloseButton label={label} data-deck-dialog-focus="" onClick={onClose} />;
}
