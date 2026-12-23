import { useRef, type ReactNode } from 'react';
import { useKeyboardScroll } from './useKeyboardScroll';

export function ConfirmationList({
  variant = 'collection',
  children,
}: Readonly<{ variant?: 'collection' | 'card'; children: ReactNode }>) {
  const listRef = useRef<HTMLUListElement>(null);
  useKeyboardScroll(listRef, children);

  const layout = variant === 'card' ? 'mt-3 max-h-48' : 'mt-3 max-h-[36dvh]';
  return (
    <ul
      ref={listRef}
      className={`action-confirmation-list ${layout} divide-y divide-line overflow-auto rounded-control border px-3 text-label focus-visible:focus-ring`}
    >
      {children}
    </ul>
  );
}
