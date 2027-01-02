import { useContext, useEffect, useRef, useState, type MouseEvent } from 'react';
import { CalendarCheck, CirclePause, Layers, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { cardsLeftInReview, ContinueReview } from './ContinueReview';
import { NiceWorkCard } from './NiceWorkCard';
import { OpeningContext, useEarlyTap } from './earlyTap';
import { useStartedExamsRead } from './ExamProvider';
import { TodayExams } from './TodayExams';
import { TodayPath } from './TodayPath';
import { rememberTodayExams, rememberTodayQueue, type LastToday } from './lastToday';
import { LastTodayProblemContext, LastTodayRetry, type LastTodayProblem } from './LastTodayProblem';
import { useLargeText } from './useLargeText';
import { TodayRefreshProblem } from './TodayRefreshProblem';
import { TodayReviewCard, TodayReviewCardShape } from './TodayReviewCard';
import { TodayTopicList } from './TodayTopicList';
import { upNextLabel } from './StudyHandoffParts';
import {
  hasPausedCards,
  newCardsThatWontFit,
  nextExams,
  onlyDeck,
  type ExamNewCards,
  type ExamOverview,
} from '../application/exams';
import type { NewTopic, StudyQueue } from '../application/reviews';
import { usePreloadAces, type useTodayOverview } from './ReviewProvider';
import { UnconfirmedAccountContext } from '../../../shared/navigation/UnconfirmedAccountContext';
import { useMediaQuery } from '../../../shared/ui/useMediaQuery';
import { useRepeatedTapGuard } from '../../../shared/ui/useRepeatedTapGuard';
import { accentSecondaryButton, indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { FirstDeckCard } from '../../../shared/ui/FirstDeckCard';
import { LoadProblemCard } from '../../../shared/ui/LoadProblemCard';
import { MessageCard } from '../../../shared/ui/MessageCard';
import { LIBRARY_PATH, deckPath } from '../../../shared/navigation/paths';
import {
  countNewCards,
  isNewTopic,
  newCardsText,
  nextReviewText,
  topicAction,
  topicPath,
  type TodayTopic,
} from './reviewPresentation';
import { isAboutSkyExam, topicExamWords, type ExamsRead } from './topicExam';

export function TodayOverview({
  query,
  overview,
  last,
  showsLast,
  problem,
  username,
  pausedTopic,
  expectsExamCard,
}: Readonly<{
  query: ReturnType<typeof useTodayOverview>['query'];
  overview: StudyQueue;
  last: LastToday | null;
  showsLast: boolean;
  problem: LastTodayProblem | null;
  username: string;
  pausedTopic: string | null;
  expectsExamCard: boolean;
}>) {
  const [finished, setFinished] = useState(false);
  const confirmed = useContext(UnconfirmedAccountContext) === null;
  const preloadWins = usePreloadAces();
  const plan = useRef<HTMLDivElement>(null);
  const [shownQuestion, setShownQuestion] = useState('');
  const { opening, keepTap } = useEarlyTap();
  const refreshProblem = <TodayRefreshProblem query={query} focusAfterRetry={plan} />;
  const { studyDays = [], topics = [], newTopics = [] } = overview;
  const isOther = (topic: TodayTopic) => topic.id !== pausedTopic;
  const otherDueTopics = topics.filter(isOther);
  const otherTopics = [...topics, ...newTopics].filter(isOther);
  const examsRead = useStartedExamsRead(username, confirmed);
  const exams = examsRead.data ?? last?.exams;
  // A deck can be paused on another device, so a saved deck list can explain only the Today saved with it.
  const savedDeckList = last?.deckListIsCurrent ? last.exams : undefined;
  const deckList = showsLast ? savedDeckList : examsRead.data;
  const examsLoading = examsRead.isPending && !exams;
  const examsAnswered = examsRead.isFetched || exams !== undefined;
  const asksAboutExams = examsRead.data !== undefined || last?.examsAreCurrent !== false;
  const counting = showsLast && last?.hasCounts === false;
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
        newCardsLeft: overview.newCards > 0,
        hasRoomBelow: !expectsExamCard,
        preloadWins: confirmed ? preloadWins : undefined,
        uncounted: counting,
        countFailed: problem !== null,
      }
    : null;
  const examsForTopics = { exams, firstExamsLoad: !examsAnswered, skyNamesExams: showsPath && !largeText };
  const reviewCard = useReviewCard(query, overview, finished ? null : pausedTopic, showsLast);
  const noteLeavesNameOut = isAboutSkyExam(examsForTopics, reviewCard.topic);
  const holdsNote = asksAboutExams && !counting && reviewCard.shown && noteLeavesNameOut;
  const wontFit = holdsNote ? newCardsThatWontFit(exams) : undefined;
  const tapGuard = useRepeatedTapGuard(
    [shownQuestion, problem !== null, wontFit !== undefined, examsAnswered, asksAboutExams].join(' '),
  );
  const todayTopics = (
    <TodayTopics
      username={username}
      queue={overview}
      examsRead={examsForTopics}
      wontFit={wontFit}
      deckList={deckList}
    />
  );
  useRememberToday(username, query, pausedTopic, examsRead);

  const failed = problem !== null;
  useEffect(() => {
    const lostFocus = document.activeElement === document.body;
    if (failed && lostFocus) plan.current?.focus({ preventScroll: true });
  }, [failed]);

  function onClickCapture(event: MouseEvent<HTMLElement>) {
    tapGuard.onClickCapture(event);
    if (!event.isPropagationStopped()) keepTap(event);
  }

  function retry() {
    plan.current?.focus({ preventScroll: true });
    problem?.onRetry();
  }

  function planContent() {
    if (counting && problem) {
      return <LoadProblemCard title="Your review couldn’t load" onRetry={retry} />;
    }
    if (counting) return <TodayReviewCardShape kind={pausedTopic ? 'continue' : 'next'} />;
    if (!pausedTopic || finished) {
      return (
        <>
          {todayTopics}
          {refreshProblem}
        </>
      );
    }
    return (
      <ContinueReview
        query={query}
        overview={overview}
        checking={reviewCard.checksPaused}
        onFinished={() => setFinished(true)}
        username={username}
        topic={pausedTopic}
        fallback={todayTopics}
        otherReviews={
          otherDueTopics.length > 0 && (
            <NextTopic topics={otherDueTopics} examsRead={examsForTopics} wontFit={wontFit} />
          )
        }
        wontFit={wontFit}
        refreshProblem={refreshProblem}
        upNext={
          otherTopics.length > 0 && (
            <TodayTopicList heading={upNextLabel} topics={otherTopics} examsRead={examsForTopics} />
          )
        }
      />
    );
  }

  return (
    <OpeningContext value={opening}>
      <LastTodayProblemContext value={problem && { ...problem, onRetry: retry }}>
        <div className="today-overview loading-reveal" {...tapGuard} onClickCapture={onClickCapture}>
          <div ref={plan} tabIndex={-1} className="today-plan min-w-0 space-y-4 outline-none">
            {planContent()}
          </div>
          {exams ? (
            <TodayExams
              username={username}
              overview={exams}
              topicsToday={[...topics, ...newTopics]}
              path={path}
              largeText={largeText}
              asksAndCounts={asksAboutExams}
              isAboutSkyExam={noteLeavesNameOut}
              reviewCardHoldsWontStart={wontFit !== undefined}
              onQuestionChange={setShownQuestion}
            />
          ) : (
            <>
              {path && <TodayPath {...path} largeText={largeText} examsLoading={examsLoading} />}
              {holdsExamCardPlace && <div className="today-status" data-holds-column />}
            </>
          )}
        </div>
      </LastTodayProblemContext>
    </OpeningContext>
  );
}

/** Whether a card with a review button shows, and for which topic. A paused review comes first once it has cards left. */
function useReviewCard(
  { isSuccess, isFetching }: ReturnType<typeof useTodayOverview>['query'],
  queue: StudyQueue,
  pausedTopic: string | null,
  showsLast: boolean,
) {
  const [pausedChecked, setPausedChecked] = useState(false);
  if (isSuccess && !isFetching && !pausedChecked) setPausedChecked(true);
  const { topics = [], newTopics = [] } = queue;
  if (pausedTopic !== null && cardsLeftInReview(queue) > 0) {
    const topic = [...topics, ...newTopics].find(({ id }) => id === pausedTopic);
    return { shown: true, topic, checksPaused: false };
  }
  const checksPaused = pausedTopic !== null && !pausedChecked && !showsLast;
  const topic = checksPaused ? topics.find(({ id }) => id !== pausedTopic) : topicsUpNext(queue).at(0);
  return { shown: topic !== undefined, topic, checksPaused };
}

/** Keeps what this browser shows first on the next visit, before the server answers. */
function useRememberToday(
  username: string,
  { data: queue, dataUpdatedAt }: ReturnType<typeof useTodayOverview>['query'],
  pausedTopic: string | null,
  { data: exams, dataUpdatedAt: examsReadAt }: ReturnType<typeof useStartedExamsRead>,
) {
  useEffect(() => {
    if (!queue) return;
    rememberTodayQueue(username, queue, pausedTopic, dataUpdatedAt);
    if (exams) rememberTodayExams(username, exams, examsReadAt);
  }, [username, queue, pausedTopic, dataUpdatedAt, exams, examsReadAt]);
}

function isDayDone({ availableCards, dueCards, newCards, unintroducedCards = 0, studyDays }: StudyQueue) {
  const newCardLimitReached = newCards === 0 && unintroducedCards > 0;
  return availableCards > 0 && dueCards === 0 && !newCardLimitReached && Boolean(studyDays?.at(-1)?.studied);
}

/** The topics on the review card, the first one with its button. Empty when another card takes its place. */
function topicsUpNext(queue: StudyQueue): readonly TodayTopic[] {
  const { topics = [], newTopics = [] } = queue;
  return topics.length === 0 && isDayDone(queue) ? [] : [...topics, ...newTopics];
}

function TodayTopics({
  username,
  queue,
  examsRead,
  wontFit,
  deckList,
}: Readonly<{
  username: string;
  queue: StudyQueue;
  examsRead: ExamsRead;
  wontFit: ExamNewCards | undefined;
  deckList: ExamOverview | undefined;
}>) {
  const upNext = topicsUpNext(queue);
  if (upNext.length > 0) return <NextTopic topics={upNext} examsRead={examsRead} wontFit={wontFit} />;
  if (isDayDone(queue)) {
    return (
      <>
        <LastTodayRetry />
        <TodayCelebration username={username} queue={queue} examsRead={examsRead} />
      </>
    );
  }
  return (
    <>
      <LastTodayRetry />
      <NothingToReview queue={queue} exams={deckList} />
    </>
  );
}

function TodayCelebration({
  username,
  queue,
  examsRead,
}: Readonly<{ username: string; queue: StudyQueue; examsRead: ExamsRead }>) {
  const shortPhone = useMediaQuery('(width < 40rem) and (height < 44rem)');
  const card = { username, day: queue.studyDay ?? null };
  const openLibrary = { to: LIBRARY_PATH, label: 'Open Library', describedByMessage: false };
  if (queue.newCards === 0) {
    return (
      <NiceWorkCard {...card} nextReviewDate={queue.nextReviewDate} action={{ ...openLibrary, startsCards: false }} />
    );
  }
  const examTopic = queue.newTopics?.at(0);
  return (
    <NiceWorkCard
      {...card}
      nextReviewDate={null}
      message={
        examTopic ? (
          <NextForExam topic={examTopic} examsRead={examsRead} brief={shortPhone} />
        ) : (
          'Scheduled reviews complete. Start new cards if you’d like.'
        )
      }
      hasLongNames={examTopic && examTopic.title.length + examTopic.examName.length >= LONG_NAMES}
      action={
        examTopic
          ? { to: topicPath(examTopic), label: topicAction(examTopic), startsCards: true, describedByMessage: true }
          : { ...openLibrary, startsCards: true }
      }
    />
  );
}

function NextForExam({ topic, examsRead, brief }: Readonly<{ topic: NewTopic; examsRead: ExamsRead; brief: boolean }>) {
  const { words, holdsPlace } = topicExamWords(topic, examsRead, brief);
  const nextFor = (exam: string) => `Next for ${exam}: ${newCardsText(topic)} in ${topic.title}.`;
  const reviewsDone = 'Scheduled reviews complete. ';
  return (
    <>
      {holdsPlace && <span className="sr-only">{reviewsDone + nextFor(topic.examName)}</span>}
      <span className={holdsPlace ? 'invisible' : undefined}>{(brief ? '' : reviewsDone) + nextFor(words)}</span>
    </>
  );
}

/** Measured with names in capitals: from 42 characters in total, the button came within 4 px of the navigation at 375 × 553. */
const LONG_NAMES = 40;

function NextTopic({
  topics,
  examsRead,
  wontFit,
}: Readonly<{ topics: readonly TodayTopic[]; examsRead: ExamsRead; wontFit: ExamNewCards | undefined }>) {
  const [currentTopic, ...otherTopics] = topics;
  return (
    <TodayReviewCard
      kind="next"
      title={currentTopic.title}
      detail={currentTopic.examName && <TopicDetail topic={currentTopic} examsRead={examsRead} />}
      to={topicPath(currentTopic)}
      action={topicAction(currentTopic)}
      wontFit={wontFit}
    >
      {otherTopics.length > 0 && <TodayTopicList heading="Other topics" topics={otherTopics} examsRead={examsRead} />}
    </TodayReviewCard>
  );
}

function TopicDetail({ topic, examsRead }: Readonly<{ topic: TodayTopic; examsRead: ExamsRead }>) {
  if (!isNewTopic(topic)) return <TopicExam topic={topic} examsRead={examsRead} />;
  return (
    // A dot that would start a line is clipped at the edge.
    <span className="block overflow-x-clip">
      <span className="-ml-3 flex flex-wrap">
        <span className="pl-3">{newCardsText(topic)}</span>
        <TopicExam topic={topic} startsWithDot examsRead={examsRead} />
      </span>
    </span>
  );
}

function TopicExam({
  topic,
  startsWithDot = false,
  examsRead,
}: Readonly<{ topic: TodayTopic; startsWithDot?: boolean; examsRead: ExamsRead }>) {
  const shortPhone = useMediaQuery('(width < 40rem) and (height < 38.75rem)');
  const { words, holdsPlace } = topicExamWords(topic, examsRead, shortPhone);
  return (
    <span className={`flex max-w-full ${shortPhone ? 'basis-full' : ''}`}>
      {startsWithDot && <span className="w-3 shrink-0 text-center"> · </span>}
      <span className={`min-w-0 wrap-anywhere ${holdsPlace ? 'invisible' : ''}`}>For {words}</span>
    </span>
  );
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
