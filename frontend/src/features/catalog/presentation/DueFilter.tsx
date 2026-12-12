import { SegmentedChoice, segmentedControl } from '../../../shared/ui/SegmentedChoice';
import { compactSegmentPaddingY } from '../../../shared/ui/buttonStyles';

export type DueFilterProps = Readonly<{ dueOnly: boolean; onChange: (dueOnly: boolean) => void }>;

export const dueChoices = [
  { label: 'All cards', dueOnly: false },
  { label: 'Due only', dueOnly: true },
] as const;

const choiceStyle = `pressable flex min-h-target min-w-0 items-center justify-center px-2 ${compactSegmentPaddingY} text-center text-label font-bold wrap-anywhere`;

export function DueFilter({ dueOnly, onChange }: DueFilterProps) {
  return (
    <fieldset className={`card-due-filter ${segmentedControl} me-1 grid w-51 max-w-full shrink-0 grid-cols-2`}>
      <legend className="sr-only">Show cards</legend>
      {dueChoices.map((choice) => (
        <SegmentedChoice
          key={choice.label}
          selected={dueOnly === choice.dueOnly}
          onClick={() => onChange(choice.dueOnly)}
          className={`${choiceStyle} text-muted`}
        >
          {choice.label}
        </SegmentedChoice>
      ))}
    </fieldset>
  );
}
