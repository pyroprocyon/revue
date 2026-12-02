import { SegmentedChoice, segmentedControl } from '../../../shared/ui/SegmentedChoice';
import { Layers, LayoutGrid } from 'lucide-react';

export function CollectionLayoutSwitch({
  stack,
  onChange,
}: Readonly<{ stack: boolean; onChange: (stack: boolean) => void }>) {
  return (
    <fieldset className={`collection-layout ${segmentedControl} ml-auto hidden @min-[64rem]/workspace:flex`}>
      <legend className="sr-only">Collection layout</legend>
      <SegmentedChoice selected={!stack} onClick={() => onChange(false)}>
        <LayoutGrid aria-hidden="true" className="size-[18px] shrink-0" />
        Grid
      </SegmentedChoice>
      <SegmentedChoice selected={stack} onClick={() => onChange(true)}>
        <Layers aria-hidden="true" className="size-[18px] shrink-0" />
        Stack
      </SegmentedChoice>
    </fieldset>
  );
}
