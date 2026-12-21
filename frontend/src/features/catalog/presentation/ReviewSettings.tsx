import { notifyManager } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { SettingGroup, SettingSwitch } from '../../../shared/ui/SettingSwitch';

type Props = {
  collection: 'deck' | 'reviewer';
  paused: boolean;
  onToggle: () => Promise<unknown>;
  saving?: boolean;
  locked?: boolean;
  children?: ReactNode;
};

/** React Query tells the page about new data on a later task, which can come after the save itself ends. */
function newDataShown() {
  return new Promise<void>((resolve) => notifyManager.schedule(resolve));
}

export function ReviewSettings({
  collection,
  paused,
  onToggle,
  saving = false,
  locked = false,
  children,
}: Readonly<Props>) {
  const [requestedOn, setRequestedOn] = useState<boolean | null>(null);
  const on = requestedOn ?? !paused;
  const busy = saving || locked || requestedOn !== null;

  async function toggle(next: boolean) {
    setRequestedOn(next);
    await onToggle();
    await newDataShown();
    setRequestedOn(null);
  }

  return (
    <SettingGroup>
      <section aria-busy={busy}>
        <SettingSwitch
          label="Reviews"
          hint={
            on
              ? `On. This ${collection}’s due cards show up in Today.`
              : 'Paused. Your cards and study progress are kept.'
          }
          on={on}
          busy={busy}
          onChange={(next) => void toggle(next)}
        />
        <div className="px-4 pt-1 pb-3 empty:hidden">{children}</div>
      </section>
    </SettingGroup>
  );
}
