import { Clock, LogOut, Trash2, type LucideIcon } from 'lucide-react';

type Step = { icon: LucideIcon; title: string; text: string; destructive?: boolean };

const AFTER_THAT: Step = {
  icon: Trash2,
  title: 'After that',
  text: 'Your decks, saved reviewers, progress and results are gone for good.',
  destructive: true,
};
const SIGN_IN_TO_KEEP = 'Sign in to keep your account.';

/** Before the request, the learner sees the length of the wait, because the deadline starts with the request. */
export const BEFORE_REQUEST: readonly Step[] = [
  { icon: LogOut, title: 'Right away', text: 'Signed out on every device.' },
  { icon: Clock, title: 'For 7 days', text: SIGN_IN_TO_KEEP },
  AFTER_THAT,
];

export function signedOutSteps(deadline: string): readonly Step[] {
  return [{ icon: Clock, title: `Until ${deadline}`, text: SIGN_IN_TO_KEEP }, AFTER_THAT];
}

export function recoverySteps(deadline: string): readonly Step[] {
  const text = 'You can still keep your account. Signing out doesn’t stop the deletion.';
  return [{ icon: Clock, title: `Until ${deadline}`, text }, AFTER_THAT];
}

export function DeletionTimeline({ steps }: Readonly<{ steps: readonly Step[] }>) {
  return (
    <ol className="grid">
      {steps.map(({ icon: Icon, title, text, destructive }, index) => (
        <li key={title} className="relative flex gap-3 pb-2 last:pb-0">
          {index < steps.length - 1 && (
            <span aria-hidden="true" className="absolute top-10 bottom-0 left-5 w-px bg-line" />
          )}
          <span
            className={`grid size-10 shrink-0 place-items-center rounded-inset ${destructive ? 'bg-highlight-soft text-destructive' : 'bg-accent-soft text-accent'}`}
          >
            <Icon aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-body font-semibold text-ink">{title}</p>
            <p className="text-label text-pretty text-muted">{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
