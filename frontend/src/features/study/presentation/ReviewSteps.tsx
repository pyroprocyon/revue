import { Brain, CalendarClock, ClipboardCheck } from 'lucide-react';

export const REVIEW_STEPS_TITLE = 'How spaced repetition works';
export const REVIEW_STEPS_INTRO = 'You revisit cards after a break. Your rating helps decide how long to wait.';

const REVIEW_STEPS = [
  { icon: Brain, title: 'Answer from memory.', text: 'Give yourself a moment before turning the card.' },
  {
    icon: ClipboardCheck,
    title: 'Check and rate.',
    text: 'Rate how well and how easily you remembered.',
  },
  {
    icon: CalendarClock,
    title: 'Practice again later.',
    text: 'Hard cards come back sooner. Easy ones can wait.',
  },
];

/**
 * Shared explanation for the mobile page and desktop landing. The parent container
 * sets whether the steps stack or sit side by side.
 */
export function ReviewSteps() {
  return (
    <ol className="grid gap-4 @2xl:grid-cols-3 @2xl:gap-8">
      {REVIEW_STEPS.map(({ icon: Icon, title, text }) => (
        <li key={title} className="flex min-w-0 flex-col gap-4 @min-[20rem]:flex-row">
          <span
            aria-hidden="true"
            className="review-step-icon grid size-12 shrink-0 place-items-center rounded-control bg-accent-soft text-accent"
          >
            <Icon className="size-6" />
          </span>
          <div className="min-w-0">
            <p className="review-step-title text-section leading-tight font-extrabold tracking-tight text-balance @2xl:text-[1.6875rem]">
              {title}
            </p>
            <p className="review-step-description mt-1 text-body text-muted @2xl:text-[1.1875rem]">{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
