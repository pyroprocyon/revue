import { useId, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { FieldLayout } from '../../../shared/ui/FieldLayout';
import { PasswordInput } from './PasswordInput';
import { ForgottenPassword } from './passwordProblems';

type RevuePasswordInputProps = {
  ref: Ref<HTMLInputElement>;
  username: string;
  password: string;
  readOnly: boolean;
  isWrong: boolean;
  describedBy: string | undefined;
  onPasswordChange: (password: string) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  children?: ReactNode;
};

/** Says "Revue password", because "Password" beside an email address reads as the mailbox's password. */
export function RevuePasswordInput({
  ref,
  username,
  password,
  readOnly,
  isWrong,
  describedBy,
  onPasswordChange,
  onKeyDown,
  children,
}: Readonly<RevuePasswordInputProps>) {
  const fieldId = useId();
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
          aria-describedby={describedBy}
        />
        {children}
      </FieldLayout>
    </>
  );
}

type RevuePasswordFieldProps = Omit<RevuePasswordInputProps, 'isWrong' | 'describedBy' | 'children'> & {
  /** The message for a wrong password, which belongs to this field. Its id is `problemId`. */
  wrongPasswordMessage: ReactNode;
  problemId: string;
};

export function RevuePasswordField({ wrongPasswordMessage, problemId, ...input }: Readonly<RevuePasswordFieldProps>) {
  const isWrong = Boolean(wrongPasswordMessage);
  return (
    <>
      <RevuePasswordInput {...input} isWrong={isWrong} describedBy={isWrong ? problemId : undefined} />
      {isWrong && (
        <div>
          {wrongPasswordMessage}
          <ForgottenPassword username={input.username} className="-mb-3" />
        </div>
      )}
    </>
  );
}
