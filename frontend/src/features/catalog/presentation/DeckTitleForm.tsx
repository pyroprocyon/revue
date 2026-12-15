import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { useFirstInput } from '../../../shared/ui/useFirstInput';
import { useUnsavedDeckForm } from './useUnsavedDeckForm';
import { useRef, type ReactNode, type SubmitEvent } from 'react';
import { useActionFrame } from '../../../shared/ui/useActionFrame';
import { DECK_TITLE_MAX_LENGTH } from '../application/decks';
import { TextField } from './TextField';
import { indigoGlassButton, secondaryButton } from '../../../shared/ui/buttonStyles';

type DeckTitleFormProps = {
  className?: string;
  intro?: ReactNode;
  title: string;
  onTitleChange: (title: string) => void;
  initialTitle?: string;
  saveLabel: string;
  savingLabel?: string;
  submitButtonClass?: string;
  description?: string;
  placeholder?: string;
  saving: boolean;
  problem: ReactNode;
  prepareWrite: () => void;
  onSave: (title: string, saved: () => void) => void;
  onCancel?: () => void;
  saveOnlyWhenChanged?: boolean;
  saveDisabled?: boolean;
};

export function DeckTitleForm({
  className = '',
  intro,
  title,
  onTitleChange,
  initialTitle = '',
  saveLabel,
  savingLabel = 'Saving…',
  submitButtonClass = indigoGlassButton,
  description,
  placeholder,
  saving,
  problem,
  prepareWrite,
  onSave,
  onCancel,
  saveOnlyWhenChanged = false,
  saveDisabled = false,
}: Readonly<DeckTitleFormProps>) {
  const actionFrame = useRef<HTMLDivElement>(null);
  useActionFrame(actionFrame);
  const firstInput = useFirstInput(prepareWrite);
  const titleTooLong = title.length > DECK_TITLE_MAX_LENGTH;

  const guard = useUnsavedDeckForm(title !== initialTitle);
  const sharedRow = onCancel ? 'flex-1 basis-32' : '';

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saving && !titleTooLong && !saveDisabled) onSave(title, guard.saved);
  }

  return (
    <form onInput={firstInput} onSubmit={submit} aria-busy={saving} className={className}>
      <fieldset className="grid min-w-0 gap-4">
        <div className="deck-title-form-fields grid min-w-0 gap-4">
          {intro}
          <TextField
            label="Name"
            description={description}
            placeholder={placeholder}
            value={title}
            onChange={onTitleChange}
            maxLength={DECK_TITLE_MAX_LENGTH}
            readOnly={saving}
          />
          {titleTooLong && (
            <p className="text-support text-muted">
              Shorten the name to {DECK_TITLE_MAX_LENGTH} characters to save it.
            </p>
          )}
          {problem}
        </div>
        <div ref={actionFrame} className="deck-title-form-actions flex flex-wrap gap-3 empty:hidden">
          {onCancel && (
            <FocusKeepingButton
              className={`${secondaryButton} ${sharedRow}`}
              onClick={() => guard.cancel(onCancel)}
              unavailable={saving}
            >
              Cancel
            </FocusKeepingButton>
          )}
          {(!saveOnlyWhenChanged || title !== initialTitle) && (
            <FocusKeepingButton
              type="submit"
              className={`${submitButtonClass} ${sharedRow}`}
              unavailable={saving || titleTooLong || saveDisabled}
            >
              {saving ? savingLabel : saveLabel}
            </FocusKeepingButton>
          )}
        </div>
      </fieldset>
    </form>
  );
}
