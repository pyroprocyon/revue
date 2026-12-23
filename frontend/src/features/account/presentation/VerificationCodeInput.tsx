import type { ChangeEvent, ClipboardEvent, ComponentPropsWithRef } from 'react';

export const CODE_LENGTH = 8;
const DIGITS_BEFORE_THE_GAP = 4;

function digitsIn(text: string) {
  return text.replace(/\D/g, '');
}

function withGap(digits: string) {
  if (digits.length <= DIGITS_BEFORE_THE_GAP) return digits;
  return `${digits.slice(0, DIGITS_BEFORE_THE_GAP)} ${digits.slice(DIGITS_BEFORE_THE_GAP)}`;
}

function codeIn(text: string) {
  const digits = digitsIn(text);
  if (digits.length === CODE_LENGTH) return digits;
  // The email also says for how many hours the code works.
  return text.match(/\d+/g)?.find((number) => number.length === CODE_LENGTH);
}

type VerificationCodeInputProps = Omit<
  ComponentPropsWithRef<'input'>,
  'type' | 'value' | 'onChange' | 'onPaste' | 'className'
> & {
  digits: string;
  onDigitsChange: (digits: string) => void;
};

/**
 * One field for the whole code, because a phone's code suggestion can fill only the first of several. It has no
 * `maxLength`, which would cut a code pasted with a space.
 */
export function VerificationCodeInput({ digits, onDigitsChange, ...input }: Readonly<VerificationCodeInputProps>) {
  function type({ target, nativeEvent }: ChangeEvent<HTMLInputElement>) {
    const digitsBeforeCursor = digitsIn(target.value.slice(0, target.selectionStart ?? undefined)).length;
    let typed = digitsIn(target.value).slice(0, CODE_LENGTH);
    // The Delete key in front of the gap removes only the space, which comes straight back.
    if (typed === digits && (nativeEvent as InputEvent).inputType === 'deleteContentForward') {
      typed = typed.slice(0, digitsBeforeCursor) + typed.slice(digitsBeforeCursor + 1);
    }
    const cursor = withGap(typed.slice(0, digitsBeforeCursor)).length;
    // Written here and not left to the next render, which would move the cursor to the end.
    target.value = withGap(typed);
    target.setSelectionRange(cursor, cursor);
    onDigitsChange(typed);
  }

  // A whole pasted code replaces what the field held, such as a wrong code the learner is correcting.
  function pasteWholeCode(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = codeIn(event.clipboardData.getData('text'));
    if (pasted === undefined || input.readOnly) return;
    event.preventDefault();
    onDigitsChange(pasted);
  }

  return (
    <input
      autoComplete="one-time-code"
      inputMode="numeric"
      {...input}
      type="text"
      value={withGap(digits)}
      onChange={type}
      onPaste={pasteWholeCode}
      className="text-entry-field mt-2 block text-[length:min(var(--text-body),9vw)]! font-semibold tracking-[0.12em] tabular-nums aria-invalid:border-destructive"
    />
  );
}
