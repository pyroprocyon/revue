import { useLayoutEffect, useRef, type ReactNode } from 'react';

export function ConfirmationList({
  variant = 'collection',
  children,
}: Readonly<{ variant?: 'collection' | 'card'; children: ReactNode }>) {
  const listRef = useRef<HTMLUListElement>(null);

  useLayoutEffect(() => {
    const list = listRef.current!;
    const updateKeyboardAccess = () => {
      if (list.scrollHeight > list.clientHeight) list.tabIndex = 0;
      else list.removeAttribute('tabindex');
    };

    updateKeyboardAccess();
    const resize = new ResizeObserver(updateKeyboardAccess);
    resize.observe(list);
    return () => resize.disconnect();
  }, [children]);

  const layout = variant === 'card' ? 'my-3 max-h-48' : 'mt-3 max-h-[36dvh]';
  return (
    <ul
      ref={listRef}
      className={`action-confirmation-list ${layout} divide-y divide-line overflow-auto rounded-control border px-3 text-support focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`}
    >
      {children}
    </ul>
  );
}
