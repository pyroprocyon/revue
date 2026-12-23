import { useId, type KeyboardEvent, type Ref } from 'react';
import { FieldHint, FieldLayout } from '../../../shared/ui/FieldLayout';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { PasswordInput } from './PasswordInput';

const SHORTEST_NEW_PASSWORD = 8;

type NewPasswordFieldProps = {
  ref: Ref<HTMLInputElement>;
  password: string;
  readOnly: boolean;
  /** Why the server refused this password. It takes the place of the hint. */
  refusal: string | undefined;
  onPasswordChange: (password: string) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
};

/** One field that shows what is typed, so the learner doesn't type a new password twice. */
export function NewPasswordField({
  ref,
  password,
  readOnly,
  refusal,
  onPasswordChange,
  onKeyDown,
}: Readonly<NewPasswordFieldProps>) {
  const fieldId = useId();
  const noteId = useId();
  return (
    <FieldLayout htmlFor={fieldId} label="New password">
      <PasswordInput
        ref={ref}
        id={fieldId}
        name="newPassword"
        toggleName="new password"
        showsTyping
        autoComplete="new-password"
        required
        minLength={SHORTEST_NEW_PASSWORD}
        readOnly={readOnly}
        value={password}
        onChange={(event) => onPasswordChange(event.target.value)}
        onKeyDown={onKeyDown}
        aria-invalid={refusal !== undefined || undefined}
        aria-describedby={noteId}
      />
      {refusal === undefined ? (
        <FieldHint id={noteId} className="mt-1">
          8–64 characters. Spaces are welcome.
        </FieldHint>
      ) : (
        <ProblemMessage id={noteId} className="mt-3">
          {refusal}
        </ProblemMessage>
      )}
    </FieldLayout>
  );
}
