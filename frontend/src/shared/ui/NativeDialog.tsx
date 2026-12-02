import type { ComponentPropsWithRef, SyntheticEvent } from 'react';

type DialogName = { 'aria-label': string } | { 'aria-labelledby': string };
type NativeDialogProps = Omit<ComponentPropsWithRef<'dialog'>, 'onCancel'> &
  DialogName & { onDismiss: (event: SyntheticEvent<HTMLDialogElement>) => void };

export function NativeDialog({ onDismiss, ...dialog }: Readonly<NativeDialogProps>) {
  return (
    <dialog
      {...dialog}
      onCancel={(event) => {
        event.preventDefault();
        onDismiss(event);
      }}
    />
  );
}
