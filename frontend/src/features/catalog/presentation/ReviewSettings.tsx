import { Pause, Play } from 'lucide-react';
import type { ReactNode } from 'react';
import { secondaryButton } from '../../../shared/ui/buttonStyles';

type Props = {
  collection: 'deck' | 'reviewer';
  paused: boolean;
  onToggle: () => void;
  busy?: boolean;
  children?: ReactNode;
};

export function ReviewSettings({ collection, paused, onToggle, busy = false, children }: Readonly<Props>) {
  const Icon = paused ? Play : Pause;
  return (
    <section className="mt-7 border-t border-line pt-5" aria-busy={busy}>
      <h3 className="text-label font-bold">Reviews</h3>
      <p className="mt-1 text-support text-muted" aria-live="polite">
        {paused
          ? 'Paused. Your cards and study progress are kept. Resuming uses your saved schedule, so overdue cards are ready to review.'
          : `Pausing keeps this ${collection} out of Today. Your cards and study progress stay in Library.`}
      </p>
      <button
        type="button"
        aria-label={paused ? 'Resume reviews' : 'Pause reviews'}
        aria-disabled={busy || undefined}
        className={`${secondaryButton} mt-3 w-full text-label! wrap-anywhere aria-disabled:text-muted`}
        onClick={() => {
          if (!busy) onToggle();
        }}
      >
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        {paused ? 'Resume' : 'Pause'}
      </button>
      {children}
    </section>
  );
}
