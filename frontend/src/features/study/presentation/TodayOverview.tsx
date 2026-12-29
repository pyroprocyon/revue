import { useId, useRef, useState } from 'react';
import { CalendarCheck, CirclePause, Layers, PartyPopper, Plus } from 'lucide-react';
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
import { StudyCompletionPanel } from './StudyCompletionPanel';
import { examOfTopic, hasPausedCards, nextExams, onlyDeck, type ExamOverview } from '../application/exams';
import type { NewTopic, StudyQueue } from '../application/reviews';
import { usePreloadAces, type useTodayOverview } from './ReviewProvider';
import { useMediaQuery } from '../../../shared/ui/useMediaQuery';
import { useRepeatedTapGuard } from '../../../shared/ui/useRepeatedTapGuard';
import { accentSecondaryButton, indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { FirstDeckCard } from '../../../shared/ui/FirstDeckCard';
import { MessageCard } from '../../../shared/ui/MessageCard';
import { LIBRARY_PATH, deckPath } from '../../../shared/navigation/paths';
import { examByDayText } from './examPresentation';
import {
  countNewCards,
  isNewTopic,
  newCardsText,
  nextReviewText,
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
  const preloadWins = usePreloadAces();
  const plan = useRef<HTMLDivElement>(null);
  const [shownQuestion, setShownQuestion] = useState('');
  const tapGuard = useRepeatedTapGuard(shownQuestion);
  const refreshProblem = <TodayRefreshProblem query={query} focusAfterRetry={plan} />;
  const { studyDays = [], topics = [], newTopics = [] } = overview;
  const isOther = (topic: TodayTopic) => topic.id !== pausedTopic;
  const otherDueTopics = topics.filter(isOther);
  const otherTopics = [...topics, ...newTopics].filter(isOther);
  const { data: exams, isPending: examsLoading, isFetched: examsAnswered } = useStartedExamsRead(username);
  const holdsExamCardPlace = !examsAnswered && overview.totalCards > 0 && expectsExamCard;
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
        preloadWins,
      }
    : null;
  const examsRead = { exams, firstExamsLoad: !examsAnswered };
  const todayTopics = <TodayTopics queue={overview} examsRead={examsRead} />;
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
          onQuestionChange={setShownQuestion}
        />
      ) : (
        <>
          {path && <TodayPath {...path} largeText={largeText} examsLoading={examsLoading} />}
          {holdsExamCardPlace && <div className="today-status" data-holds-column />}
        </>
      )}
    </div>
  );
}

type ExamsRead = Readonly<{ exams: ExamOverview | undefined; firstExamsLoad: boolean }>;

function TodayTopics({ queue, examsRead }: Readonly<{ queue: StudyQueue; examsRead: ExamsRead }>) {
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
  return <NothingToReview queue={queue} exams={examsRead.exams} />;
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
        <Link
          to={canStartNewCards && examTopic ? topicPath(examTopic) : LIBRARY_PATH}
          aria-describedby={canStartNewCards && examTopic ? nextStep : undefined}
          className={`${canStartNewCards ? indigoGlassButton : accentSecondaryButton} mt-2 max-sm:w-full`}
        >
          {canStartNewCards && examTopic ? topicAction(examTopic) : 'Open Library'}
        </Link>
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

function NothingToReview({ queue, exams }: Readonly<{ queue: StudyQueue; exams: ExamOverview | undefined }>) {
  if (queue.totalCards === 0) return <NoCardsInReview exams={exams} />;
  if (queue.availableCards === 0) {
    return (
      <MessageCard
        fillsColumn
        icon={Layers}
        title="No cards available right now"
        actions={<OpenLibrary look={indigoGlassButton} />}
      >
        The cards in your Library can’t be studied right now.
      </MessageCard>
    );
  }
  if (queue.newCards > 0) {
    return (
      <MessageCard
        fillsColumn
        icon={CalendarCheck}
        title="No cards due today"
        actions={<OpenLibrary look={indigoGlassButton} />}
      >
        Open a deck or saved reviewer in Library to start its new cards.
      </MessageCard>
    );
  }
  const limitReached = (queue.unintroducedCards ?? 0) > 0;
  return (
    <MessageCard
      fillsColumn
      icon={CalendarCheck}
      title="All caught up"
      details={
        queue.nextReviewDate && (
          <p className="mt-3 text-label font-semibold text-accent-strong">
            Next review: {nextReviewText(queue.nextReviewDate)}
          </p>
        )
      }
      actions={<OpenLibrary look={accentSecondaryButton} />}
    >
      {limitReached ? 'You’ve reached today’s new-card limit. You can start more tomorrow.' : 'Nothing is due today.'}
    </MessageCard>
  );
}

function NoCardsInReview({ exams }: Readonly<{ exams: ExamOverview | undefined }>) {
  if (exams?.choices.length === 0) {
    return (
      <FirstDeckCard title="No cards to review yet">
        Make a deck for a class or exam. Its cards show up here when it’s time to review.
      </FirstDeckCard>
    );
  }
  if (exams && hasPausedCards(exams)) {
    return (
      <MessageCard
        fillsColumn
        icon={CirclePause}
        title="Your cards are paused"
        actions={<OpenLibrary look={indigoGlassButton} />}
      >
        Resume a deck or saved reviewer to review its cards here.
      </MessageCard>
    );
  }
  const emptyDeck = exams && onlyDeck(exams);
  if (emptyDeck) {
    return (
      <MessageCard
        icon={Layers}
        topic={emptyDeck.title}
        title="Your deck is empty"
        actions={
          <Link to={deckPath(emptyDeck.id)} className={indigoGlassButton}>
            <Plus aria-hidden="true" className="size-5 shrink-0" />
            Add cards
          </Link>
        }
      >
        Its cards show up here when it’s time to review.
      </MessageCard>
    );
  }
  return (
    <MessageCard icon={Layers} title="No cards to review yet" actions={<OpenLibrary look={indigoGlassButton} />}>
      Add cards to a deck in your Library. They show up here when it’s time to review.
    </MessageCard>
  );
}

function OpenLibrary({ look }: Readonly<{ look: string }>) {
  return (
    <Link to={LIBRARY_PATH} className={look}>
      Open Library
    </Link>
  );
}
