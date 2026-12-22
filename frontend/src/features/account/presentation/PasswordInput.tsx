import { Eye, EyeOff } from 'lucide-react';
import { useState, type ComponentPropsWithRef } from 'react';

type PasswordInputProps = Omit<ComponentPropsWithRef<'input'>, 'type' | 'className'> & {
  id: string;
  /** Names the password in "Show password" and "Hide password". */
  toggleName?: string;
  /** Shows the text from the first character. The field starts hidden, so password managers recognize it. */
  showsTyping?: boolean;
};

export function PasswordInput({
  toggleName = 'password',
  showsTyping = false,
  onChange,
  ...input
}: Readonly<PasswordInputProps>) {
  const [shown, setShown] = useState(showsTyping);
  const [typed, setTyped] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <div className="relative mt-2">
      <input
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        {...input}
        type={shown && (typed || !showsTyping) ? 'text' : 'password'}
        onChange={(event) => {
          setTyped(true);
          onChange?.(event);
        }}
        className="text-entry-field block pr-[calc(var(--spacing-target-fixed)+8px)]"
      />
      <button
        type="button"
        aria-label={`${shown ? 'Hide' : 'Show'} ${toggleName}`}
        aria-controls={input.id}
        onClick={() => setShown(!shown)}
        className="group/visibility-toggle absolute inset-y-0 right-0 inline-flex min-h-target w-target-fixed items-center justify-center text-muted focus-visible:outline-none"
      >
        <span
          aria-hidden="true"
          className="grid size-[36px] place-items-center rounded-full group-hover/visibility-toggle:bg-ink/8 group-active/visibility-toggle:bg-ink/10 group-focus-visible/visibility-toggle:focus-ring"
        >
          <Icon size={20} />
        </span>
      </button>
    </div>
  );
}
