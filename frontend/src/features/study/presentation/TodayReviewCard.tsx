import { useContext, useId, type ReactNode } from 'react';
import { CircleAlert, Clock3, Play } from 'lucide-react';
import { ReadActionButton } from '../../../shared/ui/InlineRetryPanel';
import { indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { LastTodayProblemContext, lastTodayText } from './LastTodayProblem';
import { canRaiseLimit, CardsThatWontStart, RaiseLimitRow } from './CardsThatWontStart';
import type { ExamNewCards } from '../application/exams';
import { StudyTopicAction, StudyTopicTitle, upNextLabel } from './StudyHandoffParts';

const card = 'today-review-card @container rounded-card pearl-card p-3 sm:p-4';
const cardRow = 'grid min-w-0 gap-3 @min-[34rem]:grid-cols-[minmax(0,1fr)_14rem] @min-[34rem]:items-center';
const cardAction = 'w-full @min-[34rem]:px-4';
const besideNote = '@min-[34rem]:col-start-2 @min-[34rem]:row-span-2 @min-[34rem]:row-start-1';

type Props = {
  kind: 'continue' | 'next';
  title?: string | null;
  detail: ReactNode;
  to: string;
  action: string;
  wontFit?: ExamNewCards;
  children?: ReactNode;
};

export function TodayReviewCard({ kind, title, detail, to, action, wontFit, children }: Readonly<Props>) {
  const headingId = useId();
  const topicId = useId();
  const problem = useContext(LastTodayProblemContext);
  const note = wontFit && !canRaiseLimit(wontFit) ? wontFit : undefined;

  return (
    <section aria-labelledby={headingId} className={card}>
      <div className={`${cardRow} ${problem ? 'short-phone:gap-2' : ''}`}>
        <div className="flex min-w-0 items-center gap-3">
          <CardIcon kind={kind} />
          <div className="grid min-w-0 gap-0.5">
            <h2 id={headingId} className="text-label font-semibold text-muted">
              {cardLabels[kind]}
            </h2>
            <div id={topicId} className="grid min-w-0 gap-0.5">
              <StudyTopicTitle title={title} />
              {detail && <p className="text-label text-muted">{detail}</p>}
            </div>
          </div>
        </div>
        {problem ? (
          <>
            <p role="alert" className="flex gap-2 text-label @min-[34rem]:col-start-1">
              <CircleAlert aria-hidden="true" className="size-[min(1.25rem,20px)] shrink-0 text-destructive" />
              <span className="min-w-0 text-balance">{lastTodayText(problem)}</span>
            </p>
            <ReadActionButton
              className={`${indigoGlassButton} ${cardAction} ${besideNote}`}
              onClick={problem.onRetry}
            />
          </>
        ) : (
          <>
            <StudyTopicAction
              to={to}
              descriptionId={topicId}
              action={action}
              className={`${cardAction} ${note ? besideNote : ''}`}
              adaptiveArrow
            />
            {note && (
              <p className="text-center text-label text-balance text-muted @min-[34rem]:-mt-2 @min-[34rem]:ms-12 @min-[34rem]:text-start">
                <CardsThatWontStart newCards={note} />
              </p>
            )}
          </>
        )}
      </div>
      {!problem && wontFit && canRaiseLimit(wontFit) && <RaiseLimitRow newCards={wontFit} />}
      {!problem && children}
    </section>
  );
}

const cardLabels = { continue: 'Continue review', next: upNextLabel };

function CardIcon({ kind }: Pick<Readonly<Props>, 'kind'>) {
  const Icon = kind === 'continue' ? Play : Clock3;
  return (
    <span className="collection-icon bg-accent-soft text-accent">
      <Icon aria-hidden="true" className="size-4" />
    </span>
  );
}

export function TodayReviewCardShape({ kind }: Pick<Readonly<Props>, 'kind'>) {
  return (
    <div className={card}>
      <output className="sr-only">Loading your review…</output>
      <div aria-hidden="true" className={cardRow}>
        <div className="flex min-w-0 items-center gap-3">
          <CardIcon kind={kind} />
          <div className="grid min-w-0 gap-0.5">
            <span className="text-label font-semibold text-muted">{cardLabels[kind]}</span>
            <span className="today-topic-shape h-4 w-38" />
            <span className="today-topic-shape h-3 w-28" />
          </div>
        </div>
        <span className="h-12 rounded-full bg-accent-soft" />
      </div>
    </div>
  );
}
