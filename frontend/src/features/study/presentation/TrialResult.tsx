import './card-light.css';
import { Flag } from 'lucide-react';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';
import { drawLightMidway, enterCard } from './cardLight';
import { StudyCompletionPanel } from './StudyCompletionPanel';

export function TrialResultHeading({ cardCount, children }: Readonly<{ cardCount: number; children: ReactNode }>) {
  const heading = useFocusOnMount<HTMLHeadingElement>();
  return (
    <header className="trial-result-heading p-compact-gutter sm:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full reviewer-glass-icon text-saved-set">
          <Flag aria-hidden="true" size={24} />
        </span>
        <h1
          {...heading}
          className="min-w-0 text-title-sm font-bold tracking-tight text-balance wrap-anywhere outline-none sm:text-title"
        >
          You practiced {cardCount} cards.
        </h1>
      </div>
      <p className="mt-2 text-body text-muted @min-[34rem]:mt-1 @min-[34rem]:ml-13 dark:text-ink">
        This practice wasn’t saved.
      </p>
      {children}
    </header>
  );
}

type TrialResultPanelProps = Readonly<{ summary: ReactNode; actions: ReactNode; children: ReactNode }>;

/** The end of a trial. The last rating's light uncovers it, like the next card. */
export function TrialResultPanel(content: TrialResultPanelProps) {
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!frame.current) return;
    const ahead = frame.current.closest<HTMLElement>('.drawn-ahead');
    if (ahead) {
      if (ahead.dataset.drawing === 'result light') drawLightMidway(frame.current);
      return;
    }
    const stop = enterCard(frame.current);
    return () => stop?.();
  }, []);
  return (
    <div ref={frame} className="uncovered-panel">
      <StudyCompletionPanel
        as="div"
        className="trial-result pearl-card-finish overflow-clip rounded-card"
        {...content}
      />
    </div>
  );
}
