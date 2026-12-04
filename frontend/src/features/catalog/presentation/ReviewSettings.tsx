import { Pause, Play } from 'lucide-react';
import type { ReactNode } from 'react';
import { secondaryButton } from '../../../shared/ui/buttonStyles';
import { dividedSettingSection, SettingActions, SettingHint, SettingTitle } from '../../../shared/ui/SettingLabel';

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
    <section className={dividedSettingSection} aria-busy={busy}>
      <SettingTitle as="h3">Reviews</SettingTitle>
      <SettingHint aria-live="polite">
        {paused
          ? 'Paused. Your cards and study progress are kept. Resuming uses your saved schedule, so overdue cards are ready to review.'
          : `Pausing keeps this ${collection} out of Today. Your cards and study progress stay in Library.`}
      </SettingHint>
      <SettingActions>
        <button
          type="button"
          aria-label={paused ? 'Resume reviews' : 'Pause reviews'}
          aria-disabled={busy || undefined}
          className={`${secondaryButton} min-w-0 max-w-full text-label! wrap-anywhere aria-disabled:text-muted`}
          onClick={() => {
            if (!busy) onToggle();
          }}
        >
          <Icon aria-hidden="true" className="size-4 shrink-0" />
          {paused ? 'Resume' : 'Pause'}
        </button>
      </SettingActions>
      {children}
    </section>
  );
}
