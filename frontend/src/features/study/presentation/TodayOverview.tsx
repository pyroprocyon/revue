import { useId, useRef, useState } from 'react';
import { CalendarCheck, Layers, PartyPopper, Pause } from 'lucide-react';
import { Link } from 'react-router';
import { ContinueReview } from './ContinueReview';
import { useStartedExamsRead } from './ExamProvider';
import { TodayExams } from './TodayExams';
import { TodayPath } from './TodayPath';
import { useLargeText } from './useLargeText';
import { TodayRefreshProblem } from './TodayRefreshProblem';
import { TodayReviewCard } from './TodayReviewCard';
import { TodayTopicList } from './TodayTopicList';
import { upNextLabel } from './StudyHandoffParts';
import { StudyEmptyStateContent } from './StudyEmptyStateContent';
import { StudyCompletionPanel } from './StudyCompletionPanel';
import { examOfTopic, hasPausedCards, nextExams, type ExamOverview } from '../application/exams';
import type { NewTopic, StudyQueue } from '../application/reviews';
import type { useTodayOverview } from './ReviewProvider';
import { useMediaQuery } from '../../../shared/ui/useMediaQuery';
import { useRepeatedTapGuard } from '../../../shared/ui/useRepeatedTapGuard';
import { indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { LIBRARY_PATH, NEW_DECK_PATH } from '../../../shared/navigation/paths';
import { examByDayText } from './examPresentation';
import {
  countNewCards,
  isNewTopic,
  newCardsText,
  nextReviewText,
  statusPanel,
  topicAction,
  topicPath,
  type TodayTopic,
} from './reviewPresentation';

export function TodayOverview({
  query,
  overview,
  username,
  pausedTopic,
  expectsExamCard,
}: Readonly<{
  query: ReturnType<typeof useTodayOverview>['query'];
  overview: StudyQueue;
  username: string;
  pausedTopic: string | null;
  expectsExamCard: boolean;
}>) {
  const [finished, setFinished] = useState(false);
  const plan = useRef<HTMLDivElement>(null);
  const [shownQuestion, setShownQuestion] = useState('');
  const tapGuard = useRepeatedTapGuard(shownQuestion);
  const refreshProblem = <TodayRefreshProblem query={query} focusAfterRetry={plan} />;
  const { studyDays = [], topics = [], newTopics = [] } = overview;
  const isOther = (topic: TodayTopic) => topic.id !== pausedTopic;
  const otherDueTopics = topics.filter(isOther);
  const otherTopics = [...topics, ...newTopics].filter(isOther);
  const { data: exams, isPending: examsLoading, isFetched: examsAnswered } = useStartedExamsRead(username);
  const [holdsStatusColumn] = useState(examsLoading && overview.totalCards > 0 && expectsExamCard);
  const largeText = useLargeText(plan);
  const showsPath =
    overview.totalCards > 0 ||
    studyDays.some((day) => day.studied) ||
    Boolean(exams && nextExams(exams.exams).length > 0);
  const path = showsPath
    ? {
        username,
        day: overview.studyDay ?? null,
        days: studyDays,
        dueCards: overview.dueCards,
        newCards: Math.min(overview.newCards, countNewCards(newTopics)),
        hasRoomBelow: !expectsExamCard,
      }
    : null;
  const examsRead = { exams, firstExamsLoad: !examsAnswered };
  const cardsPaused = exams !== undefined && hasPausedCards(exams);
  const todayTopics = <TodayTopics queue={overview} cardsPaused={cardsPaused} examsRead={examsRead} />;
  return (
    <div className="today-overview loading-reveal" {...tapGuard}>
      <div ref={plan} tabIndex={-1} className="today-plan min-w-0 space-y-4 outline-none">
        {pausedTopic && !finished ? (
          <ContinueReview
            query={query}
            onFinished={() => setFinished(true)}
            username={username}
            topic={pausedTopic}
            fallback={todayTopics}
            otherReviews={otherDueTopics.length > 0 && <NextTopic topics={otherDueTopics} examsRead={examsRead} />}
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
      {exams ? (
        <TodayExams
          username={username}
          overview={exams}
          topicsToday={[...topics, ...newTopics]}
          path={path}
          largeText={largeText}
          holdsColumn={holdsStatusColumn}
          onQuestionChange={setShownQuestion}
        />
      ) : (
        <>
          {path && <TodayPath {...path} largeText={largeText} examsLoading={examsLoading} />}
          {holdsStatusColumn && <div className="today-status" data-holds-column />}
        </>
      )}
    </div>
  );
}

type ExamsRead = Readonly<{ exams: ExamOverview | undefined; firstExamsLoad: boolean }>;
type TodayContentProps = Readonly<{ queue: StudyQueue; cardsPaused: boolean }>;

function TodayTopics({ queue, cardsPaused, examsRead }: TodayContentProps & Readonly<{ examsRead: ExamsRead }>) {
  const { topics = [], newTopics = [] } = queue;
  if (topics.length > 0) return <NextTopic topics={[...topics, ...newTopics]} examsRead={examsRead} />;
  const canStartNewCards = queue.newCards > 0;
  const newCardLimitReached = !canStartNewCards && (queue.unintroducedCards ?? 0) > 0;
  if (queue.availableCards > 0 && queue.dueCards === 0 && !newCardLimitReached && queue.studyDays?.at(-1)?.studied) {
    return (
      <TodayCelebration
        canStartNewCards={canStartNewCards}
        examTopic={newTopics.at(0)}
        examsRead={examsRead}
        nextReviewDate={queue.nextReviewDate}
      />
    );
  }
  if (newTopics.length > 0) return <NextTopic topics={newTopics} examsRead={examsRead} />;
  return (
    <div className={statusPanel}>
      <TodayContent queue={queue} cardsPaused={cardsPaused} />
    </div>
  );
}

function TodayCelebration({
  canStartNewCards,
  examTopic,
  examsRead,
  nextReviewDate,
}: Readonly<{
  canStartNewCards: boolean;
  examTopic?: NewTopic;
  examsRead: ExamsRead;
  nextReviewDate: string | null;
}>) {
  const heading = useId();
  const nextStep = useId();
  const shortPhone = useMediaQuery('(width < 40rem) and (height < 44rem)');
  const compactTopic = shortPhone ? examTopic : undefined;
  return (
    <StudyCompletionPanel
      labelledBy={heading}
      className="grid justify-items-center gap-2 rounded-card border border-line dark:border-accent/25 plain-surfaces:border-line bg-linear-to-br from-accent-soft to-surface to-80% px-4 py-6 text-center wrap-anywhere shadow-raised short-phone:py-4 sm:px-6"
      summary={
        <>
          <div className={compactTopic ? 'flex items-center gap-2' : 'contents'}>
            <span
              className={`grid shrink-0 place-items-center rounded-full border border-accent/20 bg-surface text-accent ${
                compactTopic ? 'size-8' : 'mb-2 size-15 short-phone:size-12'
              }`}
            >
              <PartyPopper aria-hidden="true" className={compactTopic ? 'size-4' : 'size-6'} />
            </span>
            <h2 id={heading} className="text-section font-bold tracking-tight">
              Nice work today!
            </h2>
          </div>
          {canStartNewCards && (
            <p id={nextStep} className="text-label text-pretty text-muted">
              {compactTopic ? <NextForExam topic={compactTopic} {...examsRead} /> : celebrationText(examTopic)}
            </p>
          )}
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

function NextForExam({ topic, ...examsRead }: ExamsRead & Readonly<{ topic: NewTopic }>) {
  const { firstExamsLoad } = examsRead;
  return (
    <>
      {firstExamsLoad && <span className="sr-only">{celebrationText(topic)}</span>}
      <span className={firstExamsLoad ? 'invisible' : undefined}>
        Next for {examWords(topic, examsRead)}: {newCardsText(topic)} in {topic.title}.
      </span>
    </>
  );
}

function celebrationText(examTopic?: NewTopic) {
  if (examTopic) {
    return `Scheduled reviews complete. Next for ${examTopic.examName}: ${newCardsText(examTopic)} in ${examTopic.title}.`;
  }
  return 'Scheduled reviews complete. Start new cards if you’d like.';
}

function NextTopic({ topics, examsRead }: Readonly<{ topics: readonly TodayTopic[]; examsRead: ExamsRead }>) {
  const [currentTopic, ...otherTopics] = topics;
  return (
    <TodayReviewCard
      kind="next"
      title={currentTopic.title}
      detail={currentTopic.examName && <TopicDetail topic={currentTopic} examsRead={examsRead} />}
      to={topicPath(currentTopic)}
      action={topicAction(currentTopic)}
    >
      {otherTopics.length > 0 && <TodayTopicList heading="Other topics" topics={otherTopics} />}
    </TodayReviewCard>
  );
}

function TopicDetail({ topic, examsRead }: Readonly<{ topic: TodayTopic; examsRead: ExamsRead }>) {
  if (!isNewTopic(topic)) return <TopicExam topic={topic} {...examsRead} />;
  return (
    // A dot that would start a line is clipped at the edge.
    <span className="block overflow-x-clip">
      <span className="-ml-3 flex flex-wrap">
        <span className="pl-3">{newCardsText(topic)}</span>
        <TopicExam topic={topic} startsWithDot {...examsRead} />
      </span>
    </span>
  );
}

function TopicExam({
  topic,
  startsWithDot = false,
  ...examsRead
}: ExamsRead & Readonly<{ topic: TodayTopic; startsWithDot?: boolean }>) {
  const shortPhone = useMediaQuery('(width < 40rem) and (height < 38.75rem)');
  const holdsPlace = shortPhone && examsRead.firstExamsLoad;
  return (
    <span className={`flex max-w-full ${shortPhone ? 'basis-full' : ''}`}>
      {startsWithDot && <span className="w-3 shrink-0 text-center"> · </span>}
      <span className={`min-w-0 wrap-anywhere ${holdsPlace ? 'invisible' : ''}`}>
        For {shortPhone ? examWords(topic, examsRead) : topic.examName}
      </span>
    </span>
  );
}

const TYPICAL_EXAM = { type: 'EXAM', daysLeft: 1 } as const;

/**
 * A long exam name pushes the main button under the navigation on short phones, so they show its day instead. The
 * exams can load after the topics, so until then invisible words of a typical length keep their place.
 */
function examWords(topic: TodayTopic, { exams, firstExamsLoad }: ExamsRead) {
  if (firstExamsLoad) return examByDayText(TYPICAL_EXAM);
  const exam = exams && examOfTopic(exams, topic);
  return exam ? examByDayText(exam) : topic.examName;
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
