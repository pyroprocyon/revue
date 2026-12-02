import type { ComponentPropsWithRef } from 'react';

type ChoiceProps = Omit<ComponentPropsWithRef<'button'>, 'type' | 'aria-pressed'> & { selected: boolean };

export function SegmentedChoice({ selected, ...button }: Readonly<ChoiceProps>) {
  return <button {...button} type="button" aria-pressed={selected} />;
}

export const segmentedControl = 'segmented-control';
export const underlinedSegment =
  'pressable flex min-h-12 min-w-0 items-center justify-center border-b-2 border-transparent px-2 text-center text-label leading-tight font-bold text-muted wrap-anywhere aria-pressed:border-accent aria-pressed:text-accent-strong';
