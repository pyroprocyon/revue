import type { ComponentProps } from 'react';

type HeadingProps = Pick<ComponentProps<'h2'>, 'id' | 'children'> & {
  as?: 'h2' | 'h3';
  prominent?: boolean;
};

export function SettingTitle({ as: Heading = 'h2', prominent = false, ...heading }: Readonly<HeadingProps>) {
  return <Heading {...heading} className={prominent ? 'text-lg/6 font-bold' : 'text-label font-bold'} />;
}

type HintProps = Pick<ComponentProps<'p'>, 'id' | 'aria-live' | 'children'>;

export function SettingHint(hint: Readonly<HintProps>) {
  return <p {...hint} className="mt-1 text-support text-muted" />;
}

export function SettingActions({ children }: Readonly<Pick<ComponentProps<'div'>, 'children'>>) {
  return <div className="mt-3 flex flex-wrap justify-end gap-2 [&>button]:px-[min(1rem,16px)]">{children}</div>;
}

export const dividedSettingSection = 'mt-7 border-t border-line pt-5';
