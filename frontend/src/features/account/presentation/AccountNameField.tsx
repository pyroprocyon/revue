import { useId, type Ref } from 'react';
import { FieldLayout } from '../../../shared/ui/FieldLayout';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';

type AccountNameFieldProps = {
  ref: Ref<HTMLInputElement>;
  name: string;
  readOnly: boolean;
  missing: boolean;
  onNameChange: (name: string) => void;
};

export function AccountNameField({ ref, name, readOnly, missing, onNameChange }: Readonly<AccountNameFieldProps>) {
  const fieldId = useId();
  const problemId = useId();
  return (
    <FieldLayout htmlFor={fieldId} label="Username or email">
      <input
        ref={ref}
        id={fieldId}
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        readOnly={readOnly}
        value={name}
        onChange={(event) => onNameChange(event.target.value)}
        aria-invalid={missing || undefined}
        aria-describedby={missing ? problemId : undefined}
        className="text-entry-field mt-2 block aria-invalid:border-destructive"
      />
      {missing && (
        <ProblemMessage id={problemId} className="mt-3">
          Enter your username or email.
        </ProblemMessage>
      )}
    </FieldLayout>
  );
}
