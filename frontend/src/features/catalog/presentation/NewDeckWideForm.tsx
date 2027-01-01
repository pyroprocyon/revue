import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { ChevronRight } from 'lucide-react';
import { useId, useRef, useState, type ReactNode, type SubmitEvent } from 'react';
import { DECK_TITLE_MAX_LENGTH } from '../application/decks';
import { withPastedSetApart } from '../application/pastedBlocks';
import { AI_CHAT_REPLY_PLACEHOLDER, AiChatHelperCard } from './AiChatHelper';
import { typeBlankLineBeforeSet } from './typeBlankLineBeforeSet';
import type { PromptStatus } from './pasteDraft';
import { CreateDeckSteps } from './CreateDeckSteps';
import { PasteExample } from './PasteExample';
import { TextField, textFieldStyle } from '../../../shared/ui/TextField';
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
  prompt: PromptStatus;
  onPromptChange: (prompt: PromptStatus) => void;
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
  prompt,
  onPromptChange,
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
  const awaitsReply = prompt !== null;
  const hasCards = text.trim() !== '';
  const [step, setStep] = useState<1 | 2>(1);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saving && !titleTooLong) onSave(guard.saved);
  }

  return (
    <form onInput={firstInput} onSubmit={submit} aria-busy={saving} noValidate className={twoPanes}>
      <fieldset className="contents">
        <div className="grid min-w-0 content-start gap-4">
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
              <p className="text-label text-muted">
                Shorten the name to {DECK_TITLE_MAX_LENGTH} characters to save it.
              </p>
            )}
            {problem}
          </div>
          <AiChatHelperCard prompt={prompt} onPromptChange={onPromptChange} />
        </div>
        <div className="pearl-card rounded-card grid min-w-0 p-5">
          <FieldLayout htmlFor={fieldId} label="Questions and answers">
            {!awaitsReply && (
              <FieldHint id={helpId} className="mt-2">
                Question on one line, answer on the next. Leave a blank line between cards.
              </FieldHint>
            )}
            <textarea
              id={fieldId}
              rows={10}
              value={text}
              readOnly={saving}
              placeholder={awaitsReply ? AI_CHAT_REPLY_PLACEHOLDER : 'Paste here'}
              aria-describedby={awaitsReply ? undefined : helpId}
              onFocus={() => setStep(2)}
              onPaste={typeBlankLineBeforeSet}
              onChange={(event) => onTextChange(withPastedSetApart(text, event.target.value))}
              className={`${textFieldStyle} mt-3 min-h-72 resize-none`}
            />
            <PasteExample />
          </FieldLayout>
          <div ref={actionFrame} className="mt-3 flex justify-end">
            <FocusKeepingButton type="submit" className={indigoGlassButton} unavailable={saving || titleTooLong}>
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
