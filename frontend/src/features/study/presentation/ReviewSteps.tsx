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

export function ReviewSteps() {
  return (
    <ol className="mt-(--public-page-gap) grid gap-3 @min-[42rem]:grid-cols-3">
      {REVIEW_STEPS.map(({ icon: Icon, title, text }) => (
        <li
          key={title}
          className="public-page-card flex min-w-0 flex-col items-start gap-3 rounded-card p-(--public-card-padding) @min-[14rem]:flex-row @min-[42rem]:flex-col"
        >
          <span
            aria-hidden="true"
            className="icon-tile grid size-10 shrink-0 place-items-center bg-accent-soft text-accent"
          >
            <Icon className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-lg leading-tight font-extrabold tracking-tight text-balance">{title}</p>
            <p className="mt-1 text-body text-muted">{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
