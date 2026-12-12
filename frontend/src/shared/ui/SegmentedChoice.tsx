import type { ComponentPropsWithRef } from 'react';
import { segmentPaddingY } from './buttonStyles';

type ChoiceProps = Omit<ComponentPropsWithRef<'button'>, 'type' | 'aria-pressed'> & { selected: boolean };

export function SegmentedChoice({ selected, ...button }: Readonly<ChoiceProps>) {
  return <button {...button} type="button" aria-pressed={selected} />;
}

export const segmentedControl = 'segmented-control';

export const segmentedRadioOption = `segmented-radio-option relative flex min-h-target min-w-0 cursor-pointer items-center justify-center gap-1.5 px-2 ${segmentPaddingY} text-center text-label font-semibold has-disabled:cursor-wait`;
