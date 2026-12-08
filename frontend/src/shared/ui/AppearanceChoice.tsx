import { Check, Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { useId, useRef } from 'react';
import { APPEARANCES, saveAppearance, type Appearance } from './appearance';
import { segmentedControl } from './SegmentedChoice';
import { useActionFrame } from './useActionFrame';
import { useAppearance } from './useAppearance';

const APPEARANCE_OPTIONS: Record<Appearance, { label: string; icon: LucideIcon }> = {
  system: { label: 'System', icon: Monitor },
  light: { label: 'Light', icon: Sun },
  dark: { label: 'Dark', icon: Moon },
};

type AppearanceLayout = 'segmented' | 'stacked' | 'list';

const FRAME_CLASSES: Record<AppearanceLayout, string> = {
  segmented: `${segmentedControl} grid grid-cols-[repeat(3,minmax(max-content,1fr))] @max-[17rem]:grid-cols-1`,
  stacked: `${segmentedControl} grid grid-cols-3`,
  list: 'grid gap-0.5',
};

const OPTION_CLASSES: Record<AppearanceLayout, string> = {
  segmented:
    'segmented-radio-option relative flex min-h-12 min-w-0 cursor-pointer flex-col items-center justify-center gap-1 px-2 py-1 text-center text-label leading-tight font-semibold',
  stacked:
    'segmented-radio-option relative flex min-h-12 min-w-0 cursor-pointer flex-col items-center justify-center gap-1 px-2 py-1 text-center text-[.8125rem] leading-tight font-semibold',
  list: 'segmented-radio-option pressable flex min-h-12 min-w-0 cursor-pointer items-center gap-2.5 rounded-control px-3 py-2 text-start text-label font-semibold has-checked:bg-accent-soft',
};

type AppearanceChoiceProps = {
  labelledBy: string;
  describedBy?: string;
  layout?: AppearanceLayout;
  className?: string;
};

export function AppearanceChoice({
  labelledBy,
  describedBy,
  layout = 'segmented',
  className = '',
}: Readonly<AppearanceChoiceProps>) {
  const appearance = useAppearance();
  const name = useId();
  const frame = useRef<HTMLFieldSetElement>(null);
  const list = layout === 'list';
  useActionFrame(frame, !list);
  return (
    <fieldset
      ref={frame}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      className={`${FRAME_CLASSES[layout]} min-w-0 max-w-full ${className}`}
    >
      {APPEARANCES.map((option) => {
        const { label, icon: Icon } = APPEARANCE_OPTIONS[option];
        const selected = appearance === option;
        return (
          <label key={option} className={OPTION_CLASSES[layout]}>
            <input
              type="radio"
              name={name}
              value={option}
              className="sr-only"
              checked={selected}
              onChange={() => saveAppearance(option)}
            />
            <Icon aria-hidden="true" className="size-4 shrink-0" />
            <span className="min-w-0 wrap-anywhere">{label}</span>
            {list && selected && <Check aria-hidden="true" className="ms-auto size-4 shrink-0 text-accent" />}
          </label>
        );
      })}
    </fieldset>
  );
}
