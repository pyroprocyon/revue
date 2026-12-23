import { useId, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { FieldLayout } from '../../../shared/ui/FieldLayout';
import { PasswordInput } from './PasswordInput';
import { ForgottenPassword } from './passwordProblems';

type RevuePasswordFieldProps = {
  ref: Ref<HTMLInputElement>;
  username: string;
  password: string;
  readOnly: boolean;
  /** The message for a wrong password, which belongs to this field. Its id is `problemId`. */
  wrongPasswordMessage: ReactNode;
  problemId: string;
  onPasswordChange: (password: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
};

/** Says "Revue password", because "Password" beside an email address reads as the mailbox's password. */
export function RevuePasswordField({
  ref,
  username,
  password,
  readOnly,
  wrongPasswordMessage,
  problemId,
  onPasswordChange,
  onKeyDown,
}: Readonly<RevuePasswordFieldProps>) {
  const fieldId = useId();
  const isWrong = Boolean(wrongPasswordMessage);
  return (
    <>
      {/* Without it, a password manager can save the email address as the username. */}
      <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
      <FieldLayout htmlFor={fieldId} label="Revue password">
        <PasswordInput
          ref={ref}
          id={fieldId}
          name="password"
          autoComplete="current-password"
          required
          readOnly={readOnly}
          value={password}
          onChange={(event) => onPasswordChange(event.target.value)}
          onKeyDown={onKeyDown}
          aria-invalid={isWrong || undefined}
          aria-describedby={isWrong ? problemId : undefined}
        />
      </FieldLayout>
      {isWrong && (
        <div>
          {wrongPasswordMessage}
          <ForgottenPassword username={username} className="-mb-3" />
        </div>
      )}
    </>
  );
}
