import { ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { SegmentedChoice, segmentedControl } from '../../../shared/ui/SegmentedChoice';
import { compactSegmentPaddingY, pillPaddingY } from '../../../shared/ui/buttonStyles';

export type DueFilterProps = Readonly<{ dueOnly: boolean; onChange: (dueOnly: boolean) => void }>;

const choices = [
  { label: 'All cards', dueOnly: false },
  { label: 'Due only', dueOnly: true },
] as const;

const choiceStyle = `pressable flex min-h-12 min-w-0 items-center justify-center px-2 ${compactSegmentPaddingY} text-center text-label font-bold wrap-anywhere`;

export function DueFilter({ dueOnly, onChange }: DueFilterProps) {
  return (
    <fieldset className={`card-due-filter ${segmentedControl} me-1 grid w-51 max-w-full shrink-0 grid-cols-2`}>
      <legend className="sr-only">Show cards</legend>
      {choices.map((choice) => (
        <SegmentedChoice
          key={choice.label}
          selected={dueOnly === choice.dueOnly}
          onClick={() => onChange(choice.dueOnly)}
          className={`${choiceStyle} text-muted`}
        >
          {choice.label}
        </SegmentedChoice>
      ))}
    </fieldset>
  );
}

export function CardScope({ dueOnly, onChange }: DueFilterProps) {
  const [open, setOpen] = useState(false);
  const scope = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const label = dueOnly ? choices[1].label : choices[0].label;

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: Event) {
      if (event.target instanceof Node && !scope.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
    };
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function closeOnEscape(event: KeyboardEvent<HTMLButtonElement>) {
    if (!open || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }

  return (
    <div ref={scope} className="relative ms-auto max-w-full">
      <button
        ref={trigger}
        type="button"
        aria-label={`Card scope: ${label}`}
        aria-controls={id}
        aria-expanded={open}
        className={`pressable inline-flex min-h-12 max-w-full items-center gap-1 rounded-full border border-line bg-surface px-3 ${pillPaddingY} text-label font-semibold text-accent wrap-anywhere max-[359px]:px-2`}
        onClick={() => setOpen(!open)}
        onKeyDown={closeOnEscape}
      >
        {label}
        <ChevronDown aria-hidden="true" className="size-3 shrink-0" />
      </button>
      <fieldset
        id={id}
        hidden={!open}
        className="card-scope-options absolute end-0 top-full z-30 mt-1 w-full rounded-control border border-line bg-surface p-1 shadow-card inset-radius [--inset-outer-radius:var(--radius-control)] [--inset-padding:0.25rem]"
      >
        <legend className="sr-only">Show cards</legend>
        {choices.map((choice) => (
          <SegmentedChoice
            key={choice.label}
            selected={dueOnly === choice.dueOnly}
            className={`${choiceStyle} w-full rounded-inset text-muted aria-pressed:bg-accent-soft aria-pressed:text-accent-strong`}
            onClick={() => {
              close();
              if (dueOnly !== choice.dueOnly) onChange(choice.dueOnly);
            }}
            onKeyDown={closeOnEscape}
          >
            {choice.label}
          </SegmentedChoice>
        ))}
      </fieldset>
    </div>
  );
}
