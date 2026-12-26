import { useId, type ReactNode } from 'react';
import { Clock3, Play } from 'lucide-react';
import { StudyTopicAction, StudyTopicTitle, upNextLabel } from './StudyHandoffParts';

type Props = {
  kind: 'continue' | 'next';
  title?: string | null;
  detail: ReactNode;
  to: string;
  action: string;
  children?: ReactNode;
};

export function TodayReviewCard({ kind, title, detail, to, action, children }: Readonly<Props>) {
  const headingId = useId();
  const topicId = useId();
  const continuing = kind === 'continue';
  const Icon = continuing ? Play : Clock3;

  return (
    <section aria-labelledby={headingId} className="today-review-card @container rounded-card pearl-card p-3 sm:p-4">
      <div className="grid min-w-0 gap-3 @min-[34rem]:grid-cols-[minmax(0,1fr)_14rem] @min-[34rem]:items-center">
        <div className="flex min-w-0 items-center gap-3">
          <span className="collection-icon bg-accent-soft text-accent">
            <Icon aria-hidden="true" className="size-4" />
          </span>
          <div className="grid min-w-0 gap-0.5">
            <h2 id={headingId} className="text-label font-semibold text-muted">
              {continuing ? 'Continue review' : upNextLabel}
            </h2>
            <div id={topicId} className="grid min-w-0 gap-0.5">
              <StudyTopicTitle title={title} />
              {detail && <p className="text-label text-muted">{detail}</p>}
            </div>
          </div>
        </div>
        <StudyTopicAction
          to={to}
          descriptionId={topicId}
          action={action}
          className="w-full @min-[34rem]:px-4"
          adaptiveArrow
        />
      </div>
      {children}
    </section>
  );
}
