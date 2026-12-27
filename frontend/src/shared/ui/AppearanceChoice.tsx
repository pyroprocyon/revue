import { Check, Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { useId, useRef } from 'react';
import { APPEARANCE_LABELS, APPEARANCES, saveAppearance, type Appearance } from './appearance';
import { segmentedControl } from './SegmentedChoice';
import { useActionFrame } from './useActionFrame';
import { useAppearance } from './useAppearance';

const APPEARANCE_ICONS: Record<Appearance, LucideIcon> = { system: Monitor, light: Sun, dark: Moon };

type AppearanceLayout = 'pictures' | 'stacked' | 'list';

const FRAME_CLASSES: Record<AppearanceLayout, string> = {
  pictures: 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,5.25rem),1fr))] gap-2',
  stacked: `${segmentedControl} grid grid-cols-3`,
  list: 'grid gap-0.5',
};

const OPTION_CLASSES: Record<AppearanceLayout, string> = {
  pictures: 'choice-tile flex-col gap-1 p-2',
  stacked:
    'segmented-radio-option relative flex min-h-target min-w-0 cursor-pointer flex-col items-center justify-center gap-1 px-2 py-1 text-center text-caption font-semibold',
  list: 'segmented-radio-option pressable flex min-h-target min-w-0 cursor-pointer items-center gap-3 rounded-control px-3 py-2 text-start text-label font-semibold has-checked:bg-accent-soft',
};

type AppearanceChoiceProps = {
  labelledBy: string;
  describedBy?: string;
  layout: AppearanceLayout;
};

export function AppearanceChoice({ labelledBy, describedBy, layout }: Readonly<AppearanceChoiceProps>) {
  const appearance = useAppearance();
  const name = useId();
  const frame = useRef<HTMLFieldSetElement>(null);
  const list = layout === 'list';
  useActionFrame(frame, layout === 'stacked');
  return (
    <fieldset
      ref={frame}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      className={`${FRAME_CLASSES[layout]} min-w-0 max-w-full`}
    >
      {APPEARANCES.map((option) => {
        const Icon = APPEARANCE_ICONS[option];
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
            {layout === 'pictures' ? (
              <span aria-hidden="true" className="appearance-picture" data-appearance={option} />
            ) : (
              <Icon aria-hidden="true" className="size-4 shrink-0" />
            )}
            <span className="min-w-0 wrap-anywhere">{APPEARANCE_LABELS[option]}</span>
            {list && selected && <Check aria-hidden="true" className="ms-auto size-4 shrink-0 text-accent" />}
          </label>
        );
      })}
    </fieldset>
  );
}
