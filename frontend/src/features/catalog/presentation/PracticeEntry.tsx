import { useId } from 'react';
import { Target } from 'lucide-react';
import { accentSecondaryButton } from '../../../shared/ui/buttonStyles';

/** `suggested` is null until the suggestions read answers. */
export type PracticeEntry = Readonly<{ suggested: number | null; onOpen: (trigger: HTMLElement) => void }>;

export function PracticeSuggestionRow({
  entry,
  className = '',
}: Readonly<{ entry: PracticeEntry; className?: string }>) {
  const titleId = useId();
  const count = entry.suggested ?? 0;
  if (count === 0) return null;
  return (
    <section
      aria-label="Suggested practice"
      className={`flex flex-wrap items-center justify-end gap-[min(0.75rem,12px)] rounded-control border border-accent/16 bg-accent-soft py-2.5 ps-3 pe-2.5 ${className}`}
    >
      <div className="flex min-w-0 flex-[1_1_9rem] items-center gap-[min(0.75rem,12px)]">
        <span
          aria-hidden="true"
          className="icon-tile grid shrink-0 place-items-center bg-surface text-accent [--icon-tile-size:min(2.5rem,40px)]"
        >
          <Target className="size-[min(1.25rem,20px)]" />
        </span>
        <span className="grid min-w-0 gap-px wrap-anywhere">
          <span id={titleId} className="text-label font-bold text-ink">
            {count === 1 ? '1 card to practice' : `${count} cards to practice`}
          </span>
          <span className="text-label text-muted">
            {count === 1 ? 'You missed or found it hard' : 'You missed or found these hard'}
          </span>
        </span>
      </div>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-describedby={titleId}
        onClick={(event) => entry.onOpen(event.currentTarget)}
        className={accentSecondaryButton}
      >
        Practice
      </button>
    </section>
  );
}

export const showsPracticeAction = (entry: PracticeEntry | undefined) => entry?.suggested === 0;
