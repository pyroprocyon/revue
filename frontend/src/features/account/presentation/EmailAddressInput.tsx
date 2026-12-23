import type { ComponentPropsWithRef } from 'react';

type EmailAddressInputProps = Omit<
  ComponentPropsWithRef<'input'>,
  'name' | 'type' | 'inputMode' | 'autoComplete' | 'required'
>;

export function EmailAddressInput({ className = '', ...input }: Readonly<EmailAddressInputProps>) {
  return (
    <input
      {...input}
      name="email"
      // Not type="email", because the browser's own message would replace ours for a mistyped address.
      type="text"
      inputMode="email"
      autoComplete="email"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      required
      className={`text-entry-field mt-2 block ${className}`}
    />
  );
}
