import { DisclosureChevron, disclosureRow, disclosureWithoutMarker } from '../../../shared/ui/Disclosure';
import { useContext, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { CalendarCheck, Check, Layers, PartyPopper } from 'lucide-react';
import { Link } from 'react-router';
import { ContinueReview } from './ContinueReview';
import { TodayReviewCard } from './TodayReviewCard';
import { StudyEmptyStateContent } from './StudyEmptyStateContent';
import { StudyCompletionPanel } from './StudyCompletionPanel';
import type { ReviewTopic, StudyDay, StudyQueue } from '../application/reviews';
import type { useTodayOverview } from './ReviewProvider';
import { REVIEW_TIME_ZONE, REVIEW_TIME_ZONE_OFFSET } from '../../../shared/product/studyRules';
import { cardCountLabel, cardNoun } from '../../../shared/ui/cardCount';
import { blueAccentButton, indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { LIBRARY_PATH, NEW_DECK_PATH, reviewTopicPath } from '../../../shared/navigation/paths';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { countDueCards, nextReviewText, reviewAction, statusPanel } from './reviewPresentation';

const weekday = new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: REVIEW_TIME_ZONE });

export function TodayOverview({
  query,
  overview,
  username,
  pausedTopic,
}: Readonly<{
  query: ReturnType<typeof useTodayOverview>['query'];
  overview: StudyQueue;
  username: string;
  pausedTopic: string | null;
}>) {
  const [finished, setFinished] = useState(false);
  const { studyDays = [], topics = [] } = overview;
  const otherTopics = topics.filter((topic) => topic.id !== pausedTopic);
  return (
    <div className="today-overview loading-reveal space-y-4">
      <StudyRhythm days={studyDays} />
      <div className="today-plan min-w-0 space-y-4">
        {pausedTopic && !finished ? (
          <ContinueReview
            query={query}
            onFinished={() => setFinished(true)}
            username={username}
            topic={pausedTopic}
            fallback={<TodayTopics queue={overview} />}
            otherReviews={otherTopics.length > 0 && <NextTopic topics={otherTopics} />}
          />
        ) : (
          <TodayTopics queue={overview} />
        )}
      </div>
    </div>
  );
}

function TodayTopics({ queue }: Readonly<{ queue: StudyQueue }>) {
  const topics = queue.topics ?? [];
  if (topics.length > 0) return <NextTopic topics={topics} />;
  const canStartNewCards = queue.newCards > 0;
  const newCardLimitReached = !canStartNewCards && (queue.unintroducedCards ?? 0) > 0;
  if (queue.availableCards > 0 && queue.dueCards === 0 && !newCardLimitReached && queue.studyDays?.at(-1)?.studied) {
    return <TodayCelebration canStartNewCards={canStartNewCards} nextReviewDate={queue.nextReviewDate} />;
  }
  return (
    <div className={statusPanel}>
      <TodayContent queue={queue} />
    </div>
  );
}

function TodayCelebration({
  canStartNewCards,
  nextReviewDate,
}: Readonly<{ canStartNewCards: boolean; nextReviewDate: string | null }>) {
  const heading = useId();
  return (
    <StudyCompletionPanel
      labelledBy={heading}
      className="grid justify-items-center gap-2 rounded-card border border-line bg-linear-to-br from-saved-set-soft to-surface to-80% px-4 py-6 text-center wrap-anywhere shadow-control short-phone:py-4 sm:px-6"
      summary={
        <>
          <span className="mb-1.5 grid size-15 place-items-center rounded-full border border-saved-set/20 bg-surface text-saved-set short-phone:size-12">
            <PartyPopper aria-hidden="true" className="size-6" />
          </span>
          <h2 id={heading} className="text-2xl leading-tight font-extrabold tracking-tight short-phone:text-section">
            Nice work today!
          </h2>
          <p className="text-base text-pretty text-muted">
            {canStartNewCards
              ? 'Scheduled reviews complete. Start new cards if you’d like.'
              : 'Today’s reviews are complete.'}
          </p>
        </>
      }
      actions={
        canStartNewCards && (
          <Link to={LIBRARY_PATH} className={`${blueAccentButton} mt-2`}>
            Open Library
          </Link>
        )
      }
    >
      {!canStartNewCards && nextReviewDate && (
        <p className="mt-2 grid w-full max-w-64 gap-0.5 rounded-control border border-saved-set/20 bg-surface px-3 py-3.5">
          <span className="text-label font-medium text-muted">Next review</span>
          <time dateTime={nextReviewDate} className="text-lg leading-tight font-bold">
            {nextReviewText(nextReviewDate)}
          </time>
        </p>
      )}
    </StudyCompletionPanel>
  );
}

const STUDY_WINDOW_DAYS = 30;
const WEEK_LENGTH = 7;

function StudyRhythm({ days }: Readonly<{ days: readonly StudyDay[] }>) {
  const studiedCount = days.filter((day) => day.studied).length;
  if (studiedCount === 0) return null;
  const studiedShare = studiedCount / STUDY_WINDOW_DAYS;
  const dayLabel = studiedCount === 1 ? 'day' : 'days';
  const week = days.slice(-WEEK_LENGTH);
  return (
    <section
      aria-label="Study rhythm"
      className="study-rhythm rounded-card border border-line bg-accent-soft p-compact-gutter sm:p-6"
    >
      <span
        aria-hidden="true"
        className={ringClass(studiedShare)}
        style={{ '--study-ring-share': studiedShare } as CSSProperties}
      >
        <span className="study-ring-fill" />
        <b className="study-ring-count">{studiedCount}</b>
      </span>
      <div className="study-rhythm-text">
        <h2 aria-label={`${studiedCount} ${dayLabel} studied`}>{dayLabel} studied</h2>
        <p>in the past {STUDY_WINDOW_DAYS} days</p>
      </div>
      <ol aria-label="Recent study days" className="study-week">
        {week.map((day, index) => {
          const isToday = index === week.length - 1;
          const dayName = weekday.format(new Date(`${day.date}T00:00:00${REVIEW_TIME_ZONE_OFFSET}`));
          return (
            <li
              key={day.date}
              aria-current={isToday ? 'date' : undefined}
              aria-label={`${nextReviewText(day.date)}, ${day.studied ? 'studied' : 'no reviews'}`}
            >
              <span
                aria-hidden="true"
                className="study-day grid justify-items-center gap-1 text-xs font-semibold text-muted"
              >
                {isToday ? 'Today' : dayName.slice(0, 2)}
                <span className={day.studied ? 'study-marker study-marker-complete' : 'study-marker'}>
                  {day.studied && <Check size={15} strokeWidth={2.75} />}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function ringClass(studiedShare: number) {
  if (studiedShare < 1 / 3) return 'study-ring study-ring-few';
  return studiedShare < 2 / 3 ? 'study-ring study-ring-some' : 'study-ring';
}

function NextTopic({ topics }: Readonly<{ topics: readonly ReviewTopic[] }>) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const pickerId = useId();
  const startLink = useRef<HTMLAnchorElement>(null);
  const requestFocus = useContext(FocusRequestContext);
  const [startOpen] = useState(() => window.matchMedia?.('(min-width: 40rem)').matches ?? false);
  const currentTopic = topics.find((topic) => topic.id === selectedId) ?? topics[0];
  const alternatives = topics.filter((topic) => topic.id !== currentTopic.id);

  useLayoutEffect(() => {
    if (selectedId !== null) requestFocus(startLink.current);
  }, [selectedId, requestFocus]);

  return (
    <TodayReviewCard
      kind="next"
      title={currentTopic.title}
      detail={`${currentTopic.dueCards} ${cardNoun(currentTopic.dueCards)} due`}
      to={reviewTopicPath(currentTopic.id)}
      action={reviewAction(currentTopic.dueCards)}
      linkRef={startLink}
    >
      {alternatives.length > 0 && (
        <details open={startOpen} className="group/picker mt-3 @min-[34rem]:ml-12">
          <summary
            className={`pressable ${disclosureRow} ${disclosureWithoutMarker} justify-between gap-2 rounded-control px-2 py-2 text-label font-semibold text-saved-set @min-[34rem]:px-0`}
          >
            <span className="min-w-0 wrap-anywhere">Other topics</span>
            <span className="ml-auto flex min-w-0 items-center gap-2">
              <span className="rounded-inset bg-saved-set-soft px-2.5 py-1 text-support font-semibold wrap-anywhere">
                {cardCountLabel(countDueCards(alternatives))} due
              </span>
              <DisclosureChevron group="picker" />
            </span>
          </summary>
          <ul
            aria-label="Review topics"
            className="ms-2 mt-0.5 divide-y divide-line border-s-2 border-s-[color:color-mix(in_srgb,var(--color-saved-set)_24%,var(--color-line))] ps-2.5 @min-[34rem]:ms-0"
          >
            {alternatives.map((topic) => (
              <li key={topic.id}>
                <button
                  type="button"
                  aria-labelledby={`${pickerId}-${topic.id}-title`}
                  aria-describedby={`${pickerId}-${topic.id}-due`}
                  className="pressable flex min-h-target w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-control py-2 ps-1.5 pe-2 text-left text-label font-semibold wrap-anywhere @min-[34rem]:pe-0"
                  onClick={() => setSelectedId(topic.id)}
                >
                  <span id={`${pickerId}-${topic.id}-title`} className="min-w-0">
                    {topic.title}
                  </span>
                  <span
                    id={`${pickerId}-${topic.id}-due`}
                    className="shrink-0 text-support font-medium text-muted tabular-nums"
                  >
                    {topic.dueCards} due
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </TodayReviewCard>
  );
}

function TodayContent({ queue }: Readonly<{ queue: StudyQueue }>) {
  const empty = queue.totalCards === 0;
  const unavailable = !empty && queue.availableCards === 0;
  const Icon = empty || unavailable ? Layers : CalendarCheck;
  const text = emptyStateText(queue);
  return (
    <>
      <StudyEmptyStateContent icon={Icon} title={text.title} description={text.description} />
      {!empty && !unavailable && queue.newCards === 0 && queue.nextReviewDate && (
        <p className="mt-4 text-label font-semibold text-accent">Next review: {nextReviewText(queue.nextReviewDate)}</p>
      )}
      {empty && (
        <Link to={NEW_DECK_PATH} className={`${indigoGlassButton} mt-6`}>
          Create a deck
        </Link>
      )}
      {queue.newCards > 0 && (
        <Link to={LIBRARY_PATH} className={`${indigoGlassButton} mt-6`}>
          Open Library
        </Link>
      )}
    </>
  );
}

function emptyStateText(queue: StudyQueue) {
  if (queue.totalCards === 0)
    return {
      title: 'No cards to review yet',
      description: 'Make your own cards for a class or exam. They will appear here to review.',
    };
  if (queue.availableCards === 0)
    return {
      title: 'No cards available right now',
      description: 'Your Library’s cards aren’t currently available to study.',
    };
  if (queue.newCards > 0)
    return {
      title: 'No cards due today',
      description: 'Open a deck or saved reviewer in Library to start its new cards.',
    };
  if ((queue.unintroducedCards ?? 0) > 0)
    return {
      title: 'All caught up',
      description: 'You’ve reached today’s new-card limit. You can start more new cards tomorrow.',
    };
  return { title: 'All caught up', description: 'Your saved progress is ready for your next visit.' };
}
