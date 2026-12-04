import type { ComponentPropsWithRef } from 'react';

type ChoiceProps = Omit<ComponentPropsWithRef<'button'>, 'type' | 'aria-pressed'> & { selected: boolean };

export function SegmentedChoice({ selected, ...button }: Readonly<ChoiceProps>) {
  return <button {...button} type="button" aria-pressed={selected} />;
}

export const segmentedControl = 'segmented-control';
