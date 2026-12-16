import type { ComponentPropsWithRef } from 'react';
import { segmentPaddingY } from './buttonStyles';

type ChoiceProps = Omit<ComponentPropsWithRef<'button'>, 'type' | 'aria-pressed'> & { selected: boolean };

export function SegmentedChoice({ selected, ...button }: Readonly<ChoiceProps>) {
  return <button {...button} type="button" aria-pressed={selected} />;
}

export const segmentedControl = 'segmented-control';

export const segmentedOption = `flex min-h-target min-w-0 items-center justify-center gap-x-2 px-2 ${segmentPaddingY} text-center text-label font-semibold`;

export const segmentedRadioOption = `segmented-radio-option relative cursor-pointer has-disabled:cursor-wait ${segmentedOption}`;
