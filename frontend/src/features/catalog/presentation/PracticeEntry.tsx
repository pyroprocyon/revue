import { useId } from 'react';
import { Target } from 'lucide-react';
import { pillPaddingY } from '../../../shared/ui/buttonStyles';
import { deckToolGlass } from './CardListTools';

export const practiceButton = `${deckToolGlass} inline-flex min-h-target items-center justify-center gap-1.5 px-4 ${pillPaddingY} text-center text-label font-semibold`;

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
      className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-control border border-accent/16 bg-accent-soft py-2.5 ps-3 pe-2.5 ${className}`}
    >
      <span
        aria-hidden="true"
        className="icon-tile grid place-items-center bg-surface text-accent [--icon-tile-size:2.5rem]"
      >
        <Target className="size-5" />
      </span>
      <span className="grid min-w-0 gap-px wrap-anywhere">
        <span id={titleId} className="text-label font-bold text-ink">
          {count === 1 ? '1 card to practice' : `${count} cards to practice`}
        </span>
        <span className="text-support text-muted">
          {count === 1 ? 'You missed or found it hard' : 'You missed or found these hard'}
        </span>
      </span>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-describedby={titleId}
        onClick={(event) => entry.onOpen(event.currentTarget)}
        className={practiceButton}
      >
        Practice
      </button>
    </section>
  );
}

export const showsPracticeAction = (entry: PracticeEntry | undefined) => entry?.suggested === 0;
