import { useId, useRef, useState, type CSSProperties } from 'react';
import { CalendarCheck, Check, Layers, PartyPopper, Pause } from 'lucide-react';
import { Link } from 'react-router';
import { ContinueReview } from './ContinueReview';
import { useStartedExamsRead } from './ExamProvider';
import { TodayExams } from './TodayExams';
import { TodayRefreshProblem } from './TodayRefreshProblem';
import { TodayReviewCard } from './TodayReviewCard';
import { TodayTopicList } from './TodayTopicList';
import { upNextLabel } from './StudyHandoffParts';
import { StudyEmptyStateContent } from './StudyEmptyStateContent';
import { StudyCompletionPanel } from './StudyCompletionPanel';
import { hasPausedCards, showsExams } from '../application/exams';
import type { NewTopic, StudyDay, StudyQueue } from '../application/reviews';
import type { useTodayOverview } from './ReviewProvider';
import { REVIEW_TIME_ZONE, REVIEW_TIME_ZONE_OFFSET } from '../../../shared/product/studyRules';
import { cardNoun } from '../../../shared/ui/cardCount';
import { indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { LIBRARY_PATH, NEW_DECK_PATH } from '../../../shared/navigation/paths';
import {
  isNewTopic,
  newCardsText,
  nextReviewText,
  statusPanel,
  topicAction,
  topicPath,
  type TodayTopic,
} from './reviewPresentation';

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
  const plan = useRef<HTMLDivElement>(null);
  const refreshProblem = <TodayRefreshProblem query={query} focusAfterRetry={plan} />;
  const { studyDays = [], topics = [], newTopics = [] } = overview;
  const isOther = (topic: TodayTopic) => topic.id !== pausedTopic;
  const otherDueTopics = topics.filter(isOther);
  const otherTopics = [...topics, ...newTopics].filter(isOther);
  const showsStudyRhythm = studyDays.some((day) => day.studied);
  const { data: exams, isPending: examsLoading } = useStartedExamsRead(username);
  const hasExams = exams !== undefined && showsExams(exams);
  // A learner with cards always gets an exam row, so the column waits for it instead of moving the main card.
  const fillsStatusColumn = showsStudyRhythm || hasExams || (examsLoading && overview.totalCards > 0);
  const cardsPaused = exams !== undefined && hasPausedCards(exams);
  const todayTopics = <TodayTopics queue={overview} cardsPaused={cardsPaused} />;
  return (
    <div className={`today-overview loading-reveal ${fillsStatusColumn ? 'today-overview-with-status' : ''}`}>
      <div ref={plan} tabIndex={-1} className="today-plan min-w-0 space-y-4 outline-none">
        {pausedTopic && !finished ? (
          <ContinueReview
            query={query}
            onFinished={() => setFinished(true)}
            username={username}
            topic={pausedTopic}
            fallback={todayTopics}
            otherReviews={otherDueTopics.length > 0 && <NextTopic topics={otherDueTopics} />}
            refreshProblem={refreshProblem}
            upNext={otherTopics.length > 0 && <TodayTopicList heading={upNextLabel} topics={otherTopics} />}
          />
        ) : (
          <>
            {todayTopics}
            {refreshProblem}
          </>
        )}
      </div>
      {(showsStudyRhythm || exams) && (
        <div className="today-status">
          {showsStudyRhythm && <StudyRhythm days={studyDays} />}
          {exams && <TodayExams username={username} overview={exams} topicsToday={[...topics, ...newTopics]} />}
        </div>
      )}
    </div>
  );
}

type TodayContentProps = Readonly<{ queue: StudyQueue; cardsPaused: boolean }>;

function TodayTopics({ queue, cardsPaused }: TodayContentProps) {
  const { topics = [], newTopics = [] } = queue;
  if (topics.length > 0) return <NextTopic topics={[...topics, ...newTopics]} />;
  const canStartNewCards = queue.newCards > 0;
  const newCardLimitReached = !canStartNewCards && (queue.unintroducedCards ?? 0) > 0;
  if (queue.availableCards > 0 && queue.dueCards === 0 && !newCardLimitReached && queue.studyDays?.at(-1)?.studied) {
    return (
      <TodayCelebration
        canStartNewCards={canStartNewCards}
        examTopic={newTopics.at(0)}
        nextReviewDate={queue.nextReviewDate}
      />
    );
  }
  if (newTopics.length > 0) return <NextTopic topics={newTopics} />;
  return (
    <div className={statusPanel}>
      <TodayContent queue={queue} cardsPaused={cardsPaused} />
    </div>
  );
}

function TodayCelebration({
  canStartNewCards,
  examTopic,
  nextReviewDate,
}: Readonly<{ canStartNewCards: boolean; examTopic?: NewTopic; nextReviewDate: string | null }>) {
  const heading = useId();
  const nextStep = useId();
  return (
    <StudyCompletionPanel
      labelledBy={heading}
      className="grid justify-items-center gap-2 rounded-card border border-line bg-linear-to-br from-accent-soft to-surface to-80% px-4 py-6 text-center wrap-anywhere shadow-raised short-phone:py-4 sm:px-6"
      summary={
        <>
          <span className="mb-2 grid size-15 place-items-center rounded-full border border-accent/20 bg-surface text-accent short-phone:size-12">
            <PartyPopper aria-hidden="true" className="size-6" />
          </span>
          <h2 id={heading} className="text-section font-bold tracking-tight">
            Nice work today!
          </h2>
          <p id={nextStep} className="text-label text-pretty text-muted">
            {celebrationText(canStartNewCards, examTopic)}
          </p>
        </>
      }
      actions={
        canStartNewCards && (
          <Link
            to={examTopic ? topicPath(examTopic) : LIBRARY_PATH}
            aria-describedby={examTopic && nextStep}
            className={`${indigoGlassButton} mt-2`}
          >
            {examTopic ? topicAction(examTopic) : 'Open Library'}
          </Link>
        )
      }
    >
      {!canStartNewCards && nextReviewDate && (
        <p className="mt-2 grid w-full max-w-64 gap-0.5 rounded-control border border-accent/20 bg-surface px-3 py-4">
          <span className="text-label font-medium text-muted">Next review</span>
          <time dateTime={nextReviewDate} className="text-body font-bold">
            {nextReviewText(nextReviewDate)}
          </time>
        </p>
      )}
    </StudyCompletionPanel>
  );
}

function celebrationText(canStartNewCards: boolean, examTopic?: NewTopic) {
  if (examTopic) {
    return `Scheduled reviews complete. Next for ${examTopic.examName}: ${newCardsText(examTopic)} in ${examTopic.title}.`;
  }
  return canStartNewCards
    ? 'Scheduled reviews complete. Start new cards if you’d like.'
    : 'Today’s reviews are complete.';
}

const STUDY_WINDOW_DAYS = 30;
const WEEK_LENGTH = 7;

function StudyRhythm({ days }: Readonly<{ days: readonly StudyDay[] }>) {
  const studiedCount = days.filter((day) => day.studied).length;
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
                className="study-day grid justify-items-center gap-1 text-micro font-semibold text-muted"
              >
                {isToday ? 'Today' : dayName.slice(0, 2)}
                <span className={day.studied ? 'study-marker study-marker-complete' : 'study-marker'}>
                  {day.studied && <Check size={16} strokeWidth={2.75} />}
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

function NextTopic({ topics }: Readonly<{ topics: readonly TodayTopic[] }>) {
  const [currentTopic, ...otherTopics] = topics;
  return (
    <TodayReviewCard
      kind="next"
      title={currentTopic.title}
      detail={<TopicDetail topic={currentTopic} />}
      to={topicPath(currentTopic)}
      action={topicAction(currentTopic)}
    >
      {otherTopics.length > 0 && <TodayTopicList heading="Other topics" topics={otherTopics} />}
    </TodayReviewCard>
  );
}

function TopicDetail({ topic }: Readonly<{ topic: TodayTopic }>) {
  const cards = isNewTopic(topic) ? newCardsText(topic) : `${topic.dueCards} ${cardNoun(topic.dueCards)} due`;
  if (!topic.examName) return cards;
  return (
    <>
      <span className="inline-block">{cards} ·</span>{' '}
      <span className="inline-block max-w-full wrap-anywhere">For {topic.examName}</span>
    </>
  );
}

function TodayContent({ queue, cardsPaused }: TodayContentProps) {
  if (queue.totalCards === 0 && cardsPaused) return <AllCardsPaused />;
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

function AllCardsPaused() {
  return (
    <>
      <StudyEmptyStateContent
        icon={Pause}
        title="Your cards are paused"
        description="Resume a deck or saved reviewer in Library to review its cards here."
      />
      <Link to={LIBRARY_PATH} className={`${indigoGlassButton} mt-6`}>
        Open Library
      </Link>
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
