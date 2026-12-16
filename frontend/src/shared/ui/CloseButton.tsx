import { X } from 'lucide-react';
import type { ComponentPropsWithRef } from 'react';
import { glassIconButton } from './buttonStyles';
import { IconButton } from './IconButton';

export function CloseButton({
  className = '',
  ...button
}: Readonly<Omit<ComponentPropsWithRef<typeof IconButton>, 'children'>>) {
  return (
    <IconButton {...button} className={`${glassIconButton} ${className}`}>
      <X aria-hidden="true" className="size-[min(1.25rem,24px)]" />
    </IconButton>
  );
}
