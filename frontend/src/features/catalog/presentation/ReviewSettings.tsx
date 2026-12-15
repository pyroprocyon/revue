import { useState, type ReactNode } from 'react';
import { SettingGroup, SettingSwitch } from '../../../shared/ui/SettingSwitch';

type Props = {
  collection: 'deck' | 'reviewer';
  paused: boolean;
  onToggle: () => void;
  saving?: boolean;
  locked?: boolean;
  children?: ReactNode;
};

export function ReviewSettings({
  collection,
  paused,
  onToggle,
  saving = false,
  locked = false,
  children,
}: Readonly<Props>) {
  const [requestedOn, setRequestedOn] = useState<boolean | null>(null);
  const on = saving && requestedOn !== null ? requestedOn : !paused;
  const busy = saving || locked;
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
          onChange={(next) => {
            setRequestedOn(next);
            onToggle();
          }}
        />
        {children}
      </section>
    </SettingGroup>
  );
}
