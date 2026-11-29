import { useCallback, useContext, useId, useLayoutEffect, useRef } from 'react';
import { BookOpenText } from 'lucide-react';
import { blueGlassOutlineButton, secondaryButton } from '../../../shared/ui/buttonStyles';
import { CardSource } from '../../../shared/ui/CardSource';
import { FocusRequestContext, InteractionPausedContext } from '../../../shared/ui/FocusRequestContext';

const detailButton =
  'pressable inline-flex min-h-12 items-center gap-1.5 rounded-control border border-accent/30 bg-surface px-2.5 py-2 text-left text-label font-semibold text-accent';

const detailsDoneButton = `${blueGlassOutlineButton} shrink-0 px-3! focus-visible:after:opacity-0!`;
const defaultDoneButton = `${secondaryButton} shrink-0 px-3! text-label!`;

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
  const label = hasNotes ? 'Card details' : 'Source';
  const horizontalPadding = hasNotes ? 'px-6 @max-[12rem]:px-compact-gutter' : 'px-compact-gutter sm:px-6';
  const headerStyle = hasNotes
    ? 'card-details-header pt-6 pb-3 @max-[12rem]:pt-compact-gutter'
    : 'bg-surface pt-compact-gutter pb-2 sm:pt-6';
  const iconStyle = hasNotes
    ? 'size-8 bg-saved-set-soft text-saved-set @min-[16rem]:grid'
    : 'size-10 bg-accent-soft text-accent @min-[18rem]:grid';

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
        onClick={() => dialog.current?.showModal()}
        className={detailButton}
      >
        <BookOpenText aria-hidden="true" className="size-4 shrink-0" />
        {label}
      </button>
      <dialog
        ref={dialog}
        inert={interactionsPaused}
        aria-labelledby={titleId}
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        className="review-detail-dialog @container m-auto max-h-[calc(100dvh-2*max(1rem,var(--phone-edge-gutter)))] w-[calc(100%-2*var(--dialog-side-gutter))] max-w-lg overflow-y-auto rounded-card bg-surface text-left text-ink shadow-card backdrop:bg-scrim/40"
      >
        <div
          className={`sticky top-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 ${horizontalPadding} ${headerStyle} ${hasNotes ? '@max-[12rem]:gap-x-2' : ''}`}
        >
          <span aria-hidden="true" className={`hidden shrink-0 place-items-center rounded-inset ${iconStyle}`}>
            <BookOpenText className="size-5" />
          </span>
          <h2
            id={titleId}
            className={`min-w-0 flex-1 font-bold wrap-break-word ${hasNotes ? 'text-section leading-tight @max-[12rem]:min-w-min @max-[12rem]:text-label' : 'basis-28 text-label @min-[20rem]:text-section'}`}
          >
            {label}
          </h2>
          <button
            type="button"
            className={`ms-auto self-start ${hasNotes ? detailsDoneButton : defaultDoneButton}`}
            onClick={close}
          >
            Done
          </button>
        </div>
        <div
          className={`text-body wrap-anywhere ${horizontalPadding} ${hasNotes ? 'grid gap-3 pt-4 pb-5 leading-[1.45]' : 'space-y-4 pt-2 pb-6'}`}
        >
          {explanation && <DetailSection title="Explanation">{explanation}</DetailSection>}
          {tip && (
            <DetailSection title="Tip to remember" className="card-details-tip">
              {tip}
            </DetailSection>
          )}
          {source && <CardSource source={source} citation={hasNotes} />}
        </div>
      </dialog>
    </>
  );
}

function DetailSection({
  title,
  children,
  className,
}: Readonly<{ title: string; children: string; className?: string }>) {
  return (
    <section className={className}>
      <h3 className="text-label leading-snug font-bold">{title}</h3>
      <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{children}</p>
    </section>
  );
}
