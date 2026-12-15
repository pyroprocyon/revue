import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { DisclosureChevron, disclosureRow, disclosureWithoutMarker } from '../../../shared/ui/Disclosure';
import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import { useFirstInput } from '../../../shared/ui/useFirstInput';
import { X } from 'lucide-react';
import { useUnsavedDeckForm } from './useUnsavedDeckForm';
import { useContext, useEffect, useId, useRef, useState, type ReactNode, type SubmitEvent } from 'react';
import { createPortal } from 'react-dom';
import { CardScreenBar } from './CardScreen';
import { draftChanged, draftOf } from './cardDraft';
import { CARD_FIELD_MAX_LENGTH, type CardDraft, type DeckCard } from '../application/decks';
import { DeckWriteProblem } from './DeckWriteProblem';
import type { DeckWriteState } from './useDecks';
import { TextField } from './TextField';
import { iconButtonSize, indigoGlassButton, secondaryButton } from '../../../shared/ui/buttonStyles';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';

const actionWidth = 'w-24 min-w-0 max-w-full';
const formAction = `${actionWidth} border px-3! text-label wrap-anywhere`;
const barActionWidth = `${actionWidth} shrink-0 @max-[21rem]/workspace:w-22 @max-[17rem]/workspace:flex-1`;
const barButton = `${barActionWidth} border px-3! text-label wrap-anywhere @max-[21rem]/workspace:px-2! @max-[17rem]/workspace:px-1!`;

type CardFormProps = {
  heading: string;
  card?: DeckCard;
  added?: boolean;
  writeState: DeckWriteState;
  prepareWrite: () => void;
  onSave: (draft: CardDraft) => void;
  onCancel: () => void;
  /** Owned by the page, so the text survives the form moving between the phone screen and the side pane. */
  draft: CardDraft;
  onDraftChange: (draft: CardDraft) => void;
  beforeFields?: ReactNode;
};

export function CardForm({
  heading,
  card,
  added,
  writeState,
  prepareWrite,
  onSave,
  onCancel,
  draft,
  onDraftChange,
  beforeFields,
}: Readonly<CardFormProps>) {
  const saving = writeState.status === 'saving';
  const firstInput = useFirstInput(prepareWrite);
  const [initialDraft] = useState(() => draftOf(card));
  const [detailsInitiallyOpen] = useState(() => Boolean(draft.explanation || draft.memoryHook));
  const dirty = draftChanged(draft, initialDraft);
  const canSave = dirty && !saving;
  const guard = useUnsavedDeckForm(dirty);
  const cancelLabel = card ? 'Cancel' : 'Close new card editor';
  const cancelContent = card ? 'Cancel' : <X aria-hidden="true" className="size-5" />;
  const bar = useContext(CardScreenBar);
  const headingFocus = useFocusOnMount<HTMLHeadingElement>(bar?.slot !== null);
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const element = form.current;
    if (!element) return;
    const { top } = element.getBoundingClientRect();
    const topIsOnScreen = top >= 0 && top < window.innerHeight;
    if (!topIsOnScreen) element.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }, []);

  function field(name: keyof CardDraft) {
    return {
      value: draft[name],
      readOnly: saving,
      maxLength: CARD_FIELD_MAX_LENGTH[name],
      onChange: (value: string) => onDraftChange({ ...draft, [name]: value }),
    };
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSave) onSave(draft);
  }

  const cancel = () => guard.cancel(onCancel);
  useToastFeedback('success', added ? 'Card added.' : null, { dialog: 'workspace-sheet' });

  return (
    <form
      id={formId}
      onInput={firstInput}
      ref={form}
      onSubmit={submit}
      onInvalid={(event) => {
        const firstInvalid = event.currentTarget.querySelector<HTMLTextAreaElement>('textarea:invalid');
        if (firstInvalid && event.target === firstInvalid) {
          firstInvalid.labels[0]?.scrollIntoView({ block: 'center', behavior: 'instant' });
        }
      }}
      aria-busy={saving}
      className="@container/card-form scroll-mt-20 scroll-mb-24 overflow-clip rounded-card pearl-card-finish sm:scroll-mb-4"
    >
      {bar === null && (
        <div
          data-card-form-bar
          className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-line bg-surface px-compact-gutter py-3"
        >
          <h2 {...headingFocus} className="text-section font-bold outline-none">
            {heading}
          </h2>
          <div className="flex min-w-0 flex-wrap gap-action-gap">
            <button
              type="button"
              aria-label={cancelLabel}
              className={`${secondaryButton} ${card ? formAction : iconButtonSize} border-transparent`}
              onClick={cancel}
              disabled={saving}
            >
              {cancelContent}
            </button>
            <FocusKeepingButton
              type="submit"
              aria-label={saving ? undefined : 'Save card'}
              className={`${indigoGlassButton} ${formAction} border-transparent`}
              unavailable={!canSave}
            >
              {saving ? 'Saving…' : 'Save'}
            </FocusKeepingButton>
          </div>
        </div>
      )}
      <div className={`grid min-w-0 gap-2.5 p-compact-gutter sm:gap-4 ${bar ? 'sm:p-6' : ''}`}>
        {bar?.slot &&
          createPortal(
            <div className="flex w-full flex-wrap items-center gap-2">
              <div className={card ? 'contents' : barActionWidth}>
                <button
                  type="button"
                  aria-label={cancelLabel}
                  onClick={cancel}
                  disabled={saving}
                  className={`${secondaryButton} ${card ? barButton : iconButtonSize} border-transparent`}
                >
                  {cancelContent}
                </button>
              </div>
              <div className="min-w-20 flex-1 text-center leading-tight @max-[17rem]/workspace:order-first @max-[17rem]/workspace:basis-full">
                <h2 {...headingFocus} className="text-label font-bold outline-none">
                  {heading}
                </h2>
              </div>
              <FocusKeepingButton
                type="submit"
                form={formId}
                aria-label={saving ? undefined : 'Save card'}
                unavailable={!canSave}
                className={`${indigoGlassButton} ${barButton} border-transparent`}
              >
                {saving ? 'Saving…' : 'Save'}
              </FocusKeepingButton>
            </div>,
            bar.slot,
          )}
        <DeckWriteProblem state={writeState} focusOnFailure />
        {beforeFields}
        <div className="grid min-w-0 gap-2.5 sm:gap-4 @min-[34rem]/card-form:grid-cols-2">
          <TextField label="Question" growWithText rows={3} {...field('question')} />
          <TextField
            label="Answer"
            growWithText
            rows={3}
            note="Keep it to one idea"
            nearLimitNote="Add extra details under Optional details, in Explanation."
            {...field('answer')}
          />
        </div>
        <TextField
          label="Source"
          note="Optional for your own cards"
          placeholder="Book, page or link"
          description="Start a link with https:// or www."
          growWithText
          rows={1}
          optional
          {...field('source')}
        />
        <details open={detailsInitiallyOpen} className="group mt-1 border-t border-line pt-1">
          <summary
            className={`pressable -mx-2 ${disclosureRow} ${disclosureWithoutMarker} justify-between gap-3 rounded-control px-2 text-label font-semibold text-accent`}
          >
            Optional details
            <DisclosureChevron />
          </summary>
          <div className="grid min-w-0 gap-2.5 pb-1 sm:gap-4">
            <TextField label="Explanation" growWithText rows={3} optional {...field('explanation')} />
            <TextField label="Tip to remember" optional {...field('memoryHook')} />
          </div>
        </details>
      </div>
    </form>
  );
}
