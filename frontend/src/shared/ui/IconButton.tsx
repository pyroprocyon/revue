import type { ComponentPropsWithRef } from 'react';

type IconButtonProps = Omit<ComponentPropsWithRef<'button'>, 'type' | 'aria-label'> & { label: string };

export const roundIconButton = 'pressable grid place-items-center rounded-full';

export function IconButton({ label, className = '', ...button }: Readonly<IconButtonProps>) {
  return <button {...button} type="button" aria-label={label} className={`${roundIconButton} ${className}`} />;
}
