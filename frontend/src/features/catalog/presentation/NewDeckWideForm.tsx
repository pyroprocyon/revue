import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { ChevronRight } from 'lucide-react';
import { useId, useRef, useState, type ReactNode, type SubmitEvent } from 'react';
import { DECK_TITLE_MAX_LENGTH } from '../application/decks';
import { CreateDeckSteps } from './CreateDeckSteps';
import { PasteExample } from './PasteExample';
import { TextField, textFieldStyle } from './TextField';
import { useUnsavedDeckForm } from './useUnsavedDeckForm';
import { twoPanes } from './cardBrowserLayout';
import { FieldHint, FieldLayout } from '../../../shared/ui/FieldLayout';
import { indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { useActionFrame } from '../../../shared/ui/useActionFrame';
import { useFirstInput } from '../../../shared/ui/useFirstInput';

type NewDeckWideFormProps = {
  title: string;
  onTitleChange: (title: string) => void;
  text: string;
  onTextChange: (text: string) => void;
  prepareWrite: () => void;
  saving: boolean;
  problem: ReactNode;
  onSave: (saved: () => void) => void;
};

export function NewDeckWideForm({
  title,
  onTitleChange,
  text,
  onTextChange,
  prepareWrite,
  saving,
  problem,
  onSave,
}: Readonly<NewDeckWideFormProps>) {
  const actionFrame = useRef<HTMLDivElement>(null);
  useActionFrame(actionFrame);
  const firstInput = useFirstInput(prepareWrite);
  const guard = useUnsavedDeckForm(title !== '' || text.trim() !== '');
  const fieldId = useId();
  const helpId = useId();
  const titleTooLong = title.length > DECK_TITLE_MAX_LENGTH;
  const hasCards = text.trim() !== '';
  const [step, setStep] = useState<1 | 2>(1);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saving && !titleTooLong) onSave(guard.saved);
  }

  return (
    <form onInput={firstInput} onSubmit={submit} aria-busy={saving} noValidate className={twoPanes}>
      <fieldset className="contents">
        <div onFocus={() => setStep(1)} className="pearl-card rounded-card grid min-w-0 gap-4 p-5">
          <CreateDeckSteps current={step} finished={title.trim() ? 1 : 0} />
          <TextField
            label="Name"
            description="Only you can see it."
            placeholder="e.g. Anatomy midterms"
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
        <div className="pearl-card rounded-card grid min-w-0 p-5">
          <FieldLayout htmlFor={fieldId} label="Questions and answers">
            <FieldHint id={helpId} className="mt-1.5">
              Question on one line, answer on the next. Leave a blank line between cards.
            </FieldHint>
            <textarea
              id={fieldId}
              rows={10}
              value={text}
              readOnly={saving}
              placeholder="Paste here"
              aria-describedby={helpId}
              onFocus={() => setStep(2)}
              onChange={(event) => onTextChange(event.target.value)}
              className={`${textFieldStyle} mt-3 min-h-72 resize-none`}
            />
            <PasteExample />
          </FieldLayout>
          <div ref={actionFrame} className="mt-3 flex">
            <FocusKeepingButton
              type="submit"
              className={`${indigoGlassButton} border border-transparent aria-disabled:border-line`}
              unavailable={saving || titleTooLong}
            >
              {createLabel(saving, hasCards)}
              {hasCards && !saving && <ChevronRight aria-hidden="true" className="size-5 shrink-0" />}
            </FocusKeepingButton>
          </div>
        </div>
      </fieldset>
    </form>
  );
}

function createLabel(saving: boolean, hasCards: boolean) {
  if (saving) return 'Creating…';
  return hasCards ? 'Create and preview cards' : 'Create';
}
