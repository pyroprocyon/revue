import { CalendarDays } from 'lucide-react';
import type { NearestExamDay } from '../../../shared/product/nearestExamDay';
import { importExamNote } from './importExamNote';

export function ImportExamNote({ day }: Readonly<{ day: NearestExamDay }>) {
  const { count, rest, detail } = importExamNote(day);
  return (
    <p className="flex items-start gap-2 text-label wrap-anywhere text-muted">
      <CalendarDays aria-hidden="true" className="mt-[0.2em] size-[1.1em] shrink-0 text-accent" />
      <span className="grid min-w-0">
        <span className="text-balance">
          <b className="font-semibold text-ink tabular-nums">{count}</b> {rest}
          {detail && <span className="sr-only">.</span>}
        </span>
        {detail && <span>{detail}</span>}
      </span>
    </p>
  );
}
