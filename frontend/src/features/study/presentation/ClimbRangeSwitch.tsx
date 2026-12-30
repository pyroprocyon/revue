import type { CSSProperties } from 'react';
import { SegmentedChoice } from '../../../shared/ui/SegmentedChoice';
import type { ClimbRange } from '../application/climb';

const RANGE_NAMES: Record<ClimbRange, string> = { week: '7 days', month: 'Month', year: 'Year', all: 'All' };

type ClimbRangeSwitchProps = Readonly<{
  ranges: readonly ClimbRange[];
  range: ClimbRange;
  onPick: (range: ClimbRange) => void;
}>;

export function ClimbRangeSwitch({ ranges, range, onPick }: ClimbRangeSwitchProps) {
  return (
    <fieldset
      className="climb-ranges"
      style={{ '--count': ranges.length, '--picked': ranges.indexOf(range) } as CSSProperties}
    >
      <legend className="sr-only">Time shown</legend>
      <span aria-hidden="true" className="climb-range-mark" />
      {ranges.map((each) => (
        <SegmentedChoice key={each} selected={each === range} onClick={() => onPick(each)}>
          {RANGE_NAMES[each]}
        </SegmentedChoice>
      ))}
    </fieldset>
  );
}
