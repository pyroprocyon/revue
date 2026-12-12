import { Check } from 'lucide-react';

const STEPS = ['Name it', 'Add cards'];

export function CreateDeckSteps({ current, finished = current - 1 }: Readonly<{ current: 1 | 2; finished?: number }>) {
  return (
    <ol aria-label="Steps" className="create-deck-steps mb-3 sm:mb-4">
      {STEPS.map((label, index) => {
        const step = index + 1;
        const done = step < current && step <= finished;
        return (
          <li
            key={label}
            aria-current={step === current ? 'step' : undefined}
            className="text-support font-bold text-muted aria-[current=step]:text-accent-strong"
          >
            <span aria-hidden="true" className="create-deck-step-marker">
              {done ? <Check className="size-4" /> : step}
            </span>
            <span className="min-w-0 wrap-anywhere">
              {label}
              {done && <span className="sr-only">, done</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
