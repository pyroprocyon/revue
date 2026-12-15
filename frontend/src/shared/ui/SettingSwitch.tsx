import { Trash2 } from 'lucide-react';
import { useId, type ReactNode, type Ref } from 'react';

export function SettingGroup({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="setting-group">{children}</div>;
}

type SwitchProps = {
  label: string;
  hint: string;
  on: boolean;
  busy?: boolean;
  onChange: (on: boolean) => void;
};

export function SettingSwitch({ label, hint, on, busy = false, onChange }: Readonly<SwitchProps>) {
  const labelId = useId();
  const hintId = useId();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={labelId}
      aria-describedby={hintId}
      aria-disabled={busy || undefined}
      className="setting-switch-row pressable"
      onClick={() => {
        if (!busy) onChange(!on);
      }}
    >
      <span className="min-w-0">
        <span id={labelId} className="block text-label font-bold">
          {label}
        </span>
        <span id={hintId} aria-live="polite" className="mt-0.5 block text-support text-muted">
          {hint}
        </span>
      </span>
      <span aria-hidden="true" className="setting-switch" />
    </button>
  );
}

type DangerRowProps = {
  ref?: Ref<HTMLButtonElement>;
  titleId: string;
  label: string;
  hint: string;
  onClick: () => void;
};

export function SettingDangerRow({ ref, titleId, label, hint, onClick }: Readonly<DangerRowProps>) {
  const hintId = useId();
  return (
    <button
      ref={ref}
      type="button"
      aria-describedby={hintId}
      aria-labelledby={titleId}
      className="setting-danger-row pressable"
      onClick={onClick}
    >
      <Trash2 aria-hidden="true" className="mt-0.5 size-[1.125em] shrink-0" />
      <span className="min-w-0">
        <span id={titleId} className="block text-label">
          {label}
        </span>
        <span id={hintId} className="mt-0.5 block text-support font-normal text-muted">
          {hint}
        </span>
      </span>
    </button>
  );
}
