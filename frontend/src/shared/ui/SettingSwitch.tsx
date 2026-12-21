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
        <span id={labelId} className="block text-body font-medium">
          {label}
        </span>
        <span id={hintId} aria-live="polite" className="mt-0.5 block text-label text-muted">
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
  className?: string;
  unavailable?: boolean;
  onClick: () => void;
};

export function SettingDangerRow({
  ref,
  titleId,
  label,
  hint,
  className = '',
  unavailable,
  onClick,
}: Readonly<DangerRowProps>) {
  const hintId = useId();
  return (
    <button
      ref={ref}
      type="button"
      aria-describedby={hintId}
      aria-labelledby={titleId}
      aria-disabled={unavailable}
      className={`setting-danger-row pressable ${className}`}
      onClick={unavailable ? undefined : onClick}
    >
      <Trash2 aria-hidden="true" className="size-6 shrink-0" />
      <span className="min-w-0">
        <span id={titleId} className="block text-body font-medium">
          {label}
        </span>
        <span id={hintId} className="mt-0.5 block text-label text-muted">
          {hint}
        </span>
      </span>
    </button>
  );
}
