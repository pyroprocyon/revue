import { SegmentedChoice, underlinedSegment } from '../../../shared/ui/SegmentedChoice';
/** The study action already shows the due count, so the filter labels leave it out. */
export function DueFilter({ dueOnly, onChange }: Readonly<{ dueOnly: boolean; onChange: (dueOnly: boolean) => void }>) {
  const option = (label: string, isDue: boolean) => (
    <SegmentedChoice selected={dueOnly === isDue} onClick={() => onChange(isDue)} className={underlinedSegment}>
      {label}
    </SegmentedChoice>
  );
  return (
    <fieldset className="card-due-filter grid w-51 max-w-full min-w-0 grid-cols-2 gap-1 border-b border-line">
      <legend className="sr-only">Show cards</legend>
      {option('All cards', false)}
      {option('Due only', true)}
    </fieldset>
  );
}
