import type { ComponentProps } from 'react';

type LabelProps = Readonly<Pick<ComponentProps<'p'>, 'id' | 'children'>>;

export function SettingTitle({ id, children }: LabelProps) {
  return (
    <h2 id={id} className="text-lg/6 font-bold">
      {children}
    </h2>
  );
}

export function SettingHint({ id, children }: LabelProps) {
  return (
    <p id={id} className="mt-1 text-support text-muted">
      {children}
    </p>
  );
}

export function SettingActions({ children }: Readonly<Pick<ComponentProps<'div'>, 'children'>>) {
  return <div className="mt-3 flex flex-wrap justify-end gap-2 [&>button]:px-[min(1rem,16px)]">{children}</div>;
}
