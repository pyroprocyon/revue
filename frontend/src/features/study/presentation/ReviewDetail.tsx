import { NativeDialog } from '../../../shared/ui/NativeDialog';
import { openModalDialog } from '../../../shared/ui/openModalDialog';
import { CardDetailContent, cardDetailLabel } from '../../../shared/ui/CardDetailContent';
import { useCallback, useContext, useId, useLayoutEffect, useRef } from 'react';
import { BookOpenText, X } from 'lucide-react';
import { blueGlassOutlineButton, iconButtonSize, pillPaddingY, secondaryButton } from '../../../shared/ui/buttonStyles';
import { CardSource } from '../../../shared/ui/CardSource';
import { FocusRequestContext, InteractionPausedContext } from '../../../shared/ui/FocusRequestContext';
import { IconButton } from '../../../shared/ui/IconButton';

const detailButton = `pressable inline-flex min-h-target items-center gap-1.5 rounded-full border border-accent/30 bg-surface px-2.5 ${pillPaddingY} text-left text-label font-semibold text-accent`;

const detailCloseButton = `${blueGlassOutlineButton} focus-visible:after:opacity-0!`;

export function CardDetails({
  source,
  explanation,
  tip,
}: Readonly<{ source: string | null; explanation?: string | null; tip?: string | null }>) {
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const requestFocus = useContext(FocusRequestContext);
  const interactionsPaused = useContext(InteractionPausedContext);
  const hasNotes = Boolean(explanation || tip);
  const label = 'Card details';
  const headerStyle = hasNotes ? 'card-details-header' : 'bg-surface';
  const iconStyle = hasNotes
    ? 'size-8 bg-saved-set-soft text-saved-set @min-[16rem]:grid'
    : 'review-detail-source-icon size-10 bg-accent-soft text-accent @min-[18rem]:grid';

  const closeImmediately = useCallback(() => {
    const element = dialog.current;
    if (!element?.open) return;
    element.close();
    delete element.dataset.closing;
    requestFocus(trigger.current);
  }, [requestFocus]);

  function close() {
    const element = dialog.current;
    if (!element?.open || element.dataset.closing !== undefined) return;

    if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      closeImmediately();
      return;
    }

    element.dataset.closing = '';
    // Keep the native modal and backdrop in the top layer until the fade finishes.
    const fades = element.getAnimations?.({ subtree: true }) ?? [];
    if (fades.length === 0) {
      closeImmediately();
      return;
    }
    void Promise.allSettled(fades.map((fade) => fade.finished)).then(() => {
      if (element.dataset.closing !== undefined) closeImmediately();
    });
  }

  // A modal dialog escapes its ancestors' inert state, so close it when the session pauses.
  useLayoutEffect(() => {
    if (interactionsPaused) closeImmediately();
  }, [interactionsPaused, closeImmediately]);

  if (!source && !hasNotes) return null;

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        onClick={() => openModalDialog(dialog.current)}
        className={detailButton}
      >
        <BookOpenText aria-hidden="true" className="size-4 shrink-0" />
        {label}
      </button>
      <NativeDialog
        ref={dialog}
        inert={interactionsPaused}
        aria-labelledby={titleId}
        onDismiss={close}
        className="dialog-frame dialog-frame-reading review-detail-dialog @container text-left"
      >
        <div
          className={`dialog-frame-header flex flex-wrap items-center gap-x-3 gap-y-2 ${headerStyle} ${hasNotes ? '@max-[12rem]:gap-x-2' : ''}`}
        >
          <span aria-hidden="true" className={`hidden shrink-0 place-items-center rounded-inset ${iconStyle}`}>
            <BookOpenText className="size-5" />
          </span>
          <h2
            id={titleId}
            className={`min-w-0 flex-1 font-bold wrap-break-word ${hasNotes ? 'text-section leading-tight @max-[12rem]:min-w-min @max-[12rem]:text-label' : 'text-label @min-[20rem]:text-section'}`}
          >
            {label}
          </h2>
          <IconButton
            label="Close card details"
            className={`ms-auto self-start ${iconButtonSize} ${hasNotes ? detailCloseButton : secondaryButton}`}
            onClick={close}
          >
            <X aria-hidden="true" className="size-5" />
          </IconButton>
        </div>
        <div
          className={`dialog-frame-body text-body wrap-anywhere ${hasNotes ? 'grid gap-3 leading-[1.45]' : 'space-y-4'}`}
        >
          {explanation && (
            <section>
              <CardDetailContent title={cardDetailLabel.explanation} reading>
                {explanation}
              </CardDetailContent>
            </section>
          )}
          {tip && (
            <section className="card-details-tip">
              <CardDetailContent title={cardDetailLabel.tip} reading>
                {tip}
              </CardDetailContent>
            </section>
          )}
          {source && <CardSource source={source} citation={hasNotes} />}
        </div>
      </NativeDialog>
    </>
  );
}
