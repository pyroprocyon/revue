import { LoadProblemCard } from '../../../shared/ui/LoadProblemCard';
import './study-page.css';
import './review-result.css';
import { pageTitle } from '../../../shared/ui/LayoutParts';
import { randomUuid } from '../../../shared/randomUuid';
import { useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, useLocation, useParams, useOutletContext } from 'react-router';
import { ArrowRight, CalendarClock, ChevronLeft, Layers, Trophy } from 'lucide-react';
import {
  ReviewFailure,
  type AnswerTimes,
  type RatingRequest,
  type ReviewSelection,
  type ReviewTopic,
  type StudyCard,
  type StudyQueue,
} from '../application/reviews';
import { reachedToday, type Milestone, type TodayProgress } from '../application/reachedToday';
import { downloadDayCard, useDayCardArt, type DayCardArt } from './dayCardDownload';
import { dayAfter, finishTitle, nextDayText, type DayCardFinish, type NextStudyDay } from './dayCardFinish';
import { alsoReachedText, milestoneLine } from './milestoneText';
import { useBatchQueue, useReviewGateway, useSubmitRating, useTodayQueue } from './ReviewProvider';
import { forgetPressedCard } from './cardLight';
import { SavedCard } from './SavedCard';
import { rememberTodayQueue } from './lastToday';
import { forgetReview, pausedReview, rememberReview } from './pausedReview';
import { notShownYet, rememberShownMilestones } from './shownMilestones';
import { dayCardWasShown, rememberShownDayCard } from './shownDayCard';
import { useEntranceMotion } from './useEntranceMotion';
import { RatingButtons } from './RatingButtons';
import type { Rating } from './ratings';
import { countDueCards, nextReviewText, reviewAction } from './reviewPresentation';
import { ReviewHeading } from './ReviewHeading';
import { MessageCard } from '../../../shared/ui/MessageCard';
import { StudyCompletionPanel } from './StudyCompletionPanel';
import { StudyTopicAction, StudyTopicTitle, upNextLabel } from './StudyHandoffParts';
import { REVIEW_BATCH_SIZE } from '../../../shared/product/studyRules';
import { InlineWarning, ProblemMessage } from '../../../shared/ui/InlineWarning';
import { cardNoun, countText } from '../../../shared/ui/cardCount';
import { indigoGlassButton, secondaryButton } from '../../../shared/ui/buttonStyles';
import { TODAY_PATH, isReviewTopic, reviewTopicPath } from '../../../shared/navigation/paths';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { TODAY_JUST_READ } from '../../../shared/navigation/routeState';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { LoadingPlaceholder, LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { useFirstLoadNotice } from '../../../shared/ui/useFirstLoadNotice';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';
import { useActionFrame } from '../../../shared/ui/useActionFrame';

export function ReviewPage({ includeNew = false }: Readonly<{ includeNew?: boolean }>) {
  const { topic } = useParams();
  if (!isReviewTopic(topic)) return <Navigate replace to={TODAY_PATH} />;
  return <TopicReview key={`${topic}:${includeNew}`} selection={{ topic, includeNew }} />;
}

function TopicReview({ selection }: Readonly<{ selection: ReviewSelection }>) {
  const [finished, setFinished] = useState<{ count: number; note: string; title: string } | null>(null);
  const [completion, setCompletion] = useState<ShownCompletion | null>(null);
  const reviewed = useRef(new Set<string>());
  return (
    <div className="review-flow pb-4 sm:pb-6">
      {!completion && (
        <LoadBatch
          selection={selection}
          finishing={finished !== null}
          onConfirmed={(id) => reviewed.current.add(id)}
          onFinish={(title, note = '') => setFinished({ count: reviewed.current.size, title, note })}
        />
      )}
      {finished && (
        <ReviewCompletion
          selection={selection}
          count={finished.count}
          title={finished.title}
          note={finished.note}
          shown={completion}
          onReveal={setCompletion}
          onContinue={() => {
            setFinished(null);
            setCompletion(null);
          }}
        />
      )}
    </div>
  );
}

type ShownDayCard = DayCardFinish & { Art: DayCardArt };

/** How long the last card may stay while the day card's number loads. */
const DAY_CARD_WAIT_MS = 2000;

/** Fixed when the finish appears, so a later answer never moves or resizes the card. */
type ShownCompletion = { dayCard: ShownDayCard | null; hasNextTopic: boolean };

type Finish = (title: string, note?: string) => void;
type BatchCallbacks = { finishing: boolean; onFinish: Finish; onConfirmed: (id: string) => void };
function LoadBatch({
  selection,
  finishing,
  onFinish,
  onConfirmed,
}: Readonly<BatchCallbacks & { selection: ReviewSelection }>) {
  const query = useBatchQueue(selection);
  const { username, reviewHeader } = useOutletContext<{ username: string; reviewHeader: HTMLElement | null }>();
  useEffect(() => {
    if (selection.includeNew && query.isSuccess && query.data.cards.length > 0) {
      rememberReview(username, selection.topic);
    }
  }, [selection.includeNew, selection.topic, query.isSuccess, query.data, username]);
  if (query.data?.cards.length && !query.isError) {
    return <ReviewBatch cards={query.data.cards} finishing={finishing} onFinish={onFinish} onConfirmed={onConfirmed} />;
  }
  let feedback;
  if (query.isPending) {
    feedback = (
      <WhenSlow>
        <LoadingPlaceholder kind="study">Loading your cards…</LoadingPlaceholder>
      </WhenSlow>
    );
  } else if (query.isError) {
    feedback = <QueueError error={query.error} retry={() => void query.refetch()} busy={query.isFetching} />;
  } else {
    return (
      <NoCardsReady
        topicTitle={query.data.topicTitle}
        dailyNewCardLimitReached={selection.includeNew && (query.data.unintroducedCards ?? 0) > 0}
      />
    );
  }
  return (
    <>
      {reviewHeader ? createPortal(<ReviewHeading />, reviewHeader) : <ReviewHeading />}
      {feedback}
    </>
  );
}

function NoCardsReady({
  topicTitle,
  dailyNewCardLimitReached,
}: Readonly<{ topicTitle?: string | null; dailyNewCardLimitReached: boolean }>) {
  const heading = useFocusOnMount<HTMLHeadingElement>();
  return (
    <div className="review-pause review-result screen-enter">
      <MessageCard
        icon={CalendarClock}
        topic={topicTitle}
        heading="h1"
        headingRef={heading.ref}
        title={dailyNewCardLimitReached ? 'Daily new-card limit reached' : 'No cards ready right now'}
        actions={
          <Link className={indigoGlassButton} to={TODAY_PATH}>
            Back to Today
          </Link>
        }
      >
        {dailyNewCardLimitReached
          ? 'You can start this topic’s new cards tomorrow.'
          : 'Come back when more cards are due.'}
      </MessageCard>
    </div>
  );
}

function ReviewBatch({ cards, finishing, onFinish, onConfirmed }: Readonly<{ cards: StudyCard[] } & BatchCallbacks>) {
  const { pathname } = useLocation();
  const { reviewHeader } = useOutletContext<{ reviewHeader: HTMLElement | null }>();
  const [batch, setBatch] = useState(cards);
  const [index, setIndex] = useState(0);
  const [cardWasEdited, setCardWasEdited] = useState(false);
  const [status, setStatus] = useState<'ready' | 'saving' | 'unknown' | 'signed-out'>('ready');
  const pending = useRef<RatingRequest | null>(null);
  const busy = useRef(false);
  const retryButton = useRef<HTMLButtonElement>(null);
  const requestFocus = useContext(FocusRequestContext);
  const submitRating = useSubmitRating();
  const { prepareRating } = useReviewGateway();
  useEffect(prepareRating, [prepareRating]);
  useEffect(() => {
    void (document.fonts?.ready ?? Promise.resolve()).then(downloadDayCard).catch(() => {
      // The finish shows the trophy instead.
    });
  }, []);
  useEffect(() => {
    const button = retryButton.current;
    if (status === 'unknown' && button && document.activeElement === document.body) requestFocus(button);
  }, [status, requestFocus]);
  const card = batch[index];

  async function submit(input: RatingRequest) {
    if (busy.current) return;
    busy.current = true;
    pending.current = input;
    setStatus('saving');
    try {
      await submitRating(card.id, input);
      pending.current = null;
      onConfirmed(card.id);
      if (index + 1 === batch.length) onFinish(card.setTitle);
      else {
        setIndex((value) => value + 1);
        setCardWasEdited(false);
        setStatus('ready');
      }
    } catch (error) {
      if (error instanceof ReviewFailure && error.kind === 'signed-out') {
        setStatus('signed-out');
        return;
      }
      if (error instanceof ReviewFailure && error.reason === 'CONTENT_CHANGED' && error.currentCard) {
        tryEditedCard(error.currentCard);
        return;
      }
      if (error instanceof ReviewFailure && ['conflict', 'unavailable', 'invalid'].includes(error.kind)) {
        onFinish(card.setTitle, conflictMessage(error));
      } else {
        setStatus('unknown');
      }
    } finally {
      busy.current = false;
    }
  }

  function tryEditedCard(edited: StudyCard) {
    forgetPressedCard();
    pending.current = null;
    setBatch((current) => current.map((item, position) => (position === index ? edited : item)));
    setCardWasEdited(true);
    setStatus('ready');
  }

  function rate(rating: Rating, mode: RatingRequest['attemptMode'], times: AnswerTimes) {
    if (pending.current) return;
    const values = { again: 'AGAIN', hard: 'HARD', good: 'GOOD', easy: 'EASY' } as const;
    void submit({
      rating: values[rating],
      attemptMode: mode,
      requestId: randomUuid(),
      expectedVersion: card.version,
      contentVersion: card.contentVersion,
      ...times,
    });
  }

  if (status === 'signed-out') return <SessionExpiredRedirect returnTo={pathname} />;
  return (
    <>
      {reviewHeader && createPortal(<ReviewHeading title={card.setTitle} />, reviewHeader)}
      <progress
        aria-label="Batch progress"
        value={index}
        max={batch.length}
        aria-valuetext={`${index} of ${batch.length} ${cardNoun(batch.length)} reviewed`}
        className="sr-only"
      />
      {cardWasEdited && (
        <output className="mb-3 block sm:mb-5">
          <InlineWarning>This card was edited. Your rating wasn’t saved, so try the updated question.</InlineWarning>
        </output>
      )}
      <SavedCard
        key={`${card.id}:${card.contentVersion}`}
        card={card}
        position={{ index, total: batch.length }}
        renderControls={(mode, timesAtRating) => {
          if (status === 'saving')
            return (
              <LoadingStatus className="min-h-target">
                {finishing ? 'Finishing your review…' : 'Saving your rating…'}
              </LoadingStatus>
            );
          if (status === 'unknown')
            return (
              <div className="p-4 text-left">
                <ProblemMessage>We couldn’t confirm your rating. Retry to check and save it safely.</ProblemMessage>
                <button
                  ref={retryButton}
                  type="button"
                  onClick={() => {
                    if (pending.current) void submit(pending.current);
                  }}
                  className={`${indigoGlassButton} mt-4 w-full`}
                >
                  Retry rating
                </button>
                <p className="mt-3 text-label text-muted">
                  If you leave, Today will check what’s saved when you return.
                </p>
              </div>
            );
          return mode === 'SHOWN' ? (
            <button
              type="button"
              onClick={() => rate('again', mode, timesAtRating())}
              className={`${indigoGlassButton} review-advance-action w-full`}
            >
              {index + 1 === batch.length ? 'Finish batch' : 'Next card'}
              <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
            </button>
          ) : (
            <RatingButtons onRate={(rating) => rate(rating, mode, timesAtRating())} />
          );
        }}
      />
    </>
  );
}

function conflictMessage(error: ReviewFailure) {
  if (error.kind === 'unavailable')
    return 'This card is no longer available. Your remaining cards have been refreshed.';
  if (error.reason === 'DAILY_LIMIT')
    return 'You’ve reached today’s new-card limit. Your remaining cards have been refreshed.';
  if (error.reason === 'NOT_DUE' || error.reason === 'STALE_SCHEDULE')
    return 'This card was already reviewed or changed in another tab. Your remaining cards have been refreshed.';
  return 'This rating couldn’t be accepted. Your remaining cards have been refreshed.';
}

function ReviewCompletion({
  selection,
  count,
  title,
  note,
  shown,
  onReveal,
  onContinue,
}: Readonly<{
  selection: ReviewSelection;
  count: number;
  title: string;
  note: string;
  shown: ShownCompletion | null;
  onReveal: (completion: ShownCompletion) => void;
  onContinue: () => void;
}>) {
  const { username } = useOutletContext<{ username: string }>();
  const [pausedTopic] = useState(() => pausedReview(username));
  const query = useTodayQueue(selection);
  const learnerWide = useTodayQueue(undefined, true, pausedTopic ?? undefined);
  const requestFocus = useContext(FocusRequestContext);
  const backToToday = useRef<HTMLAnchorElement>(null);
  const currentAction = useRef<HTMLElement>(null);
  const detachedAction = useRef<{ element: HTMLElement; wasFocused: boolean }>(null);
  const reviewActionRef = useCallback((action: HTMLElement | null) => {
    if (!action && currentAction.current) {
      const element = currentAction.current;
      detachedAction.current = { element, wasFocused: document.activeElement === element };
    }
    currentAction.current = action;
  }, []);
  useLayoutEffect(() => {
    const action = detachedAction.current;
    detachedAction.current = null;
    if (action && !action.element.isConnected && document.activeElement === document.body) {
      requestFocus(backToToday.current, action.wasFocused ? undefined : action.element);
    }
  });
  const topic = confirmedCompletionQueue(query);
  const remaining = topic ? topic.dueCards + topic.newCards : 0;
  const unfinished = topic ? topic.dueCards + (topic.unintroducedCards ?? topic.newCards) : 0;
  const topicFinished = topic !== undefined && !query.isFetching && unfinished === 0;
  useEffect(() => {
    // Leaving for Today before the summary answers keeps the topic paused, so Today joins that read.
    if (topicFinished && !learnerWide.isFetching) forgetReview(username, selection.topic);
  }, [topicFinished, learnerWide.isFetching, username, selection.topic]);
  const summary = confirmedCompletionQueue(learnerWide);
  useEffect(() => {
    if (summary) rememberTodayQueue(username, summary, pausedTopic, learnerWide.dataUpdatedAt);
  }, [username, summary, pausedTopic, learnerWide.dataUpdatedAt]);
  const caughtUp = topic !== undefined && remaining === 0;
  const today = caughtUp ? summary : undefined;
  const otherTopics = today?.topics?.filter((topic) => topic.id !== selection.topic && topic.dueCards > 0) ?? [];
  const nextTopic = otherTopics[0];
  const checkingNextReview = (!topic && query.isFetching) || (caughtUp && !today && learnerWide.isFetching);
  const celebrated = count > 0;
  const { Art, downloading } = useDayCardArt(celebrated);
  const waiting = checkingNextReview || downloading;
  const waitedLongEnough = useFirstLoadNotice(waiting, celebrated ? DAY_CARD_WAIT_MS : undefined);
  const showChecking = waitedLongEnough && checkingNextReview;
  const onlyHasNote = Boolean(note) && !celebrated;
  const readyToReveal = !waiting || waitedLongEnough || onlyHasNote;
  const daysStudied = celebrated ? topic?.daysStudied : null;
  const progress = topic?.progress;
  const next = nextStudyDay(today);
  const hasNextTopic = nextTopic !== undefined;
  useLayoutEffect(() => {
    if (shown || !readyToReveal) return;
    onReveal({
      dayCard: dayCardToShow(username, Art, daysStudied, next, milestonesToShow(username, selection.topic, progress)),
      hasNextTopic,
    });
  }, [shown, readyToReveal, onReveal, Art, daysStudied, username, next, hasNextTopic, selection.topic, progress]);
  const dayCard = shown?.dayCard ?? null;
  const milestone = dayCard?.milestones[0];
  useEffect(() => {
    if (!dayCard) return;
    rememberShownDayCard(username, dayCard.day);
    if (progress) rememberShownMilestones(username, progress.today, selection.topic, dayCard.milestones);
  }, [dayCard, username, progress, selection.topic]);

  if (!shown) return null;

  return (
    <StudyCompletionPanel
      className={`review-result ${celebrated ? 'review-completion' : 'screen-enter result-panel mt-3'} ${dayCardClass(shown)}`}
      summary={
        <ReviewCompletionSummary
          count={count}
          dayCard={dayCard}
          status={topic ? remainingText(remaining, topic.availableCards, title) : title}
        />
      }
    >
      <div className={`review-completion-details ${celebrated ? 'review-completion-follow' : 'mt-4 space-y-4'}`}>
        <div className="review-completion-feedback space-y-3 empty:hidden">
          {note && <output className="block text-body text-muted">{note}</output>}
          {showChecking && <LoadingStatus>Checking your remaining cards…</LoadingStatus>}
          {query.isError && (
            <QueueError error={query.error} retry={() => void query.refetch()} busy={query.isFetching} />
          )}
          {milestone && <p className="milestone-line text-body text-pretty">{milestoneLine(milestone)}</p>}
          <NextStudyLines dayCard={dayCard} next={next} today={today} />
        </div>
        {nextTopic && <ReviewHandoff topic={nextTopic} actionRef={reviewActionRef} />}
        <CompletionActions
          remaining={remaining}
          celebrated={celebrated}
          dueElsewhere={countDueCards(otherTopics)}
          onContinue={onContinue}
          actionRef={reviewActionRef}
          backRef={backToToday}
        />
      </div>
    </StudyCompletionPanel>
  );
}

const FIRST_DAY_CARD_TEXT = 'You get a card for every day you review. Skip a day and you keep them all.';

function NextStudyLines({
  dayCard,
  next,
  today,
}: Readonly<{ dayCard: ShownDayCard | null; next: NextStudyDay | null; today: StudyQueue | undefined }>) {
  const explainsDayCards = dayCard?.isNew && dayCard.day === 1;
  const nextDay = dayCard && next ? nextDayText(dayCard.day + 1, next.date) : null;
  const alsoReached = dayCard && alsoReachedText(dayCard);
  if (alsoReached) {
    return (
      <p className="text-label text-pretty text-muted">
        <b className="font-semibold text-ink">{alsoReached}</b> {explainsDayCards && `${FIRST_DAY_CARD_TEXT} `}
        {nextDay}
      </p>
    );
  }
  return (
    <>
      {explainsDayCards && <p className="text-label font-medium text-pretty">{FIRST_DAY_CARD_TEXT}</p>}
      {next && (
        <p className="review-completion-next text-label font-semibold text-balance text-accent">
          {nextDay ?? nextReviewLine(today)}
        </p>
      )}
    </>
  );
}

function confirmedCompletionQueue(query: ReturnType<typeof useTodayQueue>) {
  return query.isSuccess && query.isFetchedAfterMount ? query.data : undefined;
}

function dayCardToShow(
  username: string,
  Art: DayCardArt | undefined,
  day: number | null | undefined,
  next: NextStudyDay | null,
  milestones: readonly Milestone[],
): ShownDayCard | null {
  if (!Art || !day) return null;
  return { Art, day, isNew: !dayCardWasShown(username, day), next, milestones };
}

function milestonesToShow(username: string, topic: string, progress: TodayProgress | null | undefined) {
  return progress ? notShownYet(username, progress.today, topic, reachedToday(progress)) : [];
}

function dayCardClass({ dayCard, hasNextTopic }: ShownCompletion) {
  if (!dayCard) return '';
  const hasMilestone = dayCard.milestones.length > 0;
  const showsSmallCard = !dayCard.isNew && !dayCard.next && !hasMilestone;
  return `day-finish ${showsSmallCard ? 'is-quiet' : ''} ${hasMilestone ? 'has-milestone' : ''} ${hasNextTopic ? 'has-next-topic' : ''}`;
}

function ReviewCompletionSummary({
  count,
  status,
  dayCard,
}: Readonly<{ count: number; status: string; dayCard: ShownDayCard | null }>) {
  const heading = useFocusOnMount<HTMLHeadingElement>();
  const titleId = useId();
  const hasMilestone = dayCard !== null && dayCard.milestones.length > 0;
  const { moving, endMotion } = useEntranceMotion(() => hasMilestone || (dayCard?.isNew ?? false));
  const celebrated = count > 0;
  const CountHeading = celebrated ? 'h2' : 'h1';
  return (
    <div
      className={celebrated ? 'review-completion-summary' : undefined}
      data-turning={(moving && !hasMilestone) || undefined}
      data-milestone-turning={(moving && hasMilestone) || undefined}
      onAnimationEnd={endMotion}
    >
      {celebrated ? (
        <CelebrationArt dayCard={dayCard} />
      ) : (
        <span className="mb-6 grid size-14 place-items-center rounded-control bg-accent-soft text-accent">
          <Layers aria-hidden="true" className="size-6" />
        </span>
      )}
      <div className="min-w-0 wrap-anywhere">
        {celebrated && (
          <h1 id={titleId} className={`mb-1 text-balance ${pageTitle} lg:text-title-lg`}>
            {finishTitle(dayCard)}
          </h1>
        )}
        <CountHeading
          {...heading}
          aria-describedby={hasMilestone ? titleId : undefined}
          className={celebrated ? 'text-body font-medium outline-none' : 'text-title font-bold outline-none'}
        >
          {count} {cardNoun(count)} reviewed
        </CountHeading>
        <p className={celebrated ? 'review-completion-status' : 'mt-3 text-body text-muted'}>{status}</p>
      </div>
    </div>
  );
}

function CelebrationArt({ dayCard }: Readonly<{ dayCard: ShownDayCard | null }>) {
  if (dayCard)
    return <dayCard.Art day={dayCard.day} isNew={dayCard.isNew} next={dayCard.next} milestones={dayCard.milestones} />;
  return (
    <div className="review-celebration" aria-hidden="true">
      <span className="review-celebration-mark">
        <Trophy className="size-8" />
      </span>
      <div className="review-confetti">
        <span />
        <span />
        <span />
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

/**
 * Overall claims come only from the learner's full Today summary; new cards are never counted as due. The previous
 * server's summary has no topics and an older next-date rule, so it supports no overall claim.
 */
function nextStudyDay(today: StudyQueue | undefined): NextStudyDay | null {
  const todayDate = today?.studyDays?.at(-1)?.date;
  if (!today?.topics || !todayDate || today.dueCards > 0 || today.newCards > 0) return null;
  const waitsForNewCards = (today.unintroducedCards ?? 0) > 0;
  const date = waitsForNewCards ? dayAfter(todayDate) : today.nextReviewDate;
  return date ? { date, today: todayDate } : null;
}

function nextReviewLine(today: StudyQueue | undefined) {
  return today?.nextReviewDate ? `Next review: ${nextReviewText(today.nextReviewDate)}` : null;
}

function ReviewHandoff({ topic, actionRef }: Readonly<{ topic: ReviewTopic; actionRef: Ref<HTMLAnchorElement> }>) {
  const labelId = useId();
  const topicId = useId();
  return (
    <section aria-labelledby={labelId} className="review-completion-next-panel">
      <div className="review-completion-topic">
        <p id={labelId} className="text-label font-bold text-accent">
          {upNextLabel}
        </p>
        <StudyTopicTitle as="h2" id={topicId} title={topic.title} className="mt-1" />
      </div>
      <StudyTopicAction
        linkRef={actionRef}
        to={reviewTopicPath(topic.id)}
        descriptionId={topicId}
        action={reviewAction(topic.dueCards)}
        className="review-completion-next-action max-w-full"
      />
    </section>
  );
}

function CompletionActions({
  remaining,
  celebrated,
  dueElsewhere,
  onContinue,
  actionRef,
  backRef,
}: Readonly<{
  remaining: number;
  celebrated: boolean;
  dueElsewhere: number;
  onContinue: () => void;
  actionRef: Ref<HTMLButtonElement>;
  backRef: Ref<HTMLAnchorElement>;
}>) {
  const hasNextTopic = dueElsewhere > 0;
  const actionFrame = useRef<HTMLDivElement>(null);
  useActionFrame(actionFrame);
  const group = hasNextTopic ? 'review-completion-footer' : 'review-completion-actions review-dock';
  const back = hasNextTopic || remaining > 0 ? `${secondaryButton} max-w-full` : indigoGlassButton;
  return (
    <div ref={actionFrame} className={celebrated || hasNextTopic ? group : 'flex flex-wrap justify-end gap-3'}>
      {hasNextTopic && (
        <p className="text-label text-muted">
          {dueElsewhere === 1
            ? '1 card is due in another topic.'
            : `${countText(dueElsewhere)} cards are due in other topics.`}
        </p>
      )}
      <Link ref={backRef} to={TODAY_PATH} state={TODAY_JUST_READ} className={back}>
        {hasNextTopic && <ChevronLeft aria-hidden="true" className="size-5 shrink-0" />}
        <span className="min-w-0 wrap-anywhere">Back to Today</span>
        {celebrated && !hasNextTopic && <ArrowRight aria-hidden="true" className="size-5 shrink-0" />}
      </Link>
      {remaining > 0 && (
        <button ref={actionRef} type="button" onClick={onContinue} className={indigoGlassButton}>
          <span className="min-w-0 wrap-anywhere">
            {remaining >= REVIEW_BATCH_SIZE ? `Continue with ${REVIEW_BATCH_SIZE}` : reviewAction(remaining)}
          </span>
          <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
        </button>
      )}
    </div>
  );
}

function remainingText(remaining: number, available: number, title: string) {
  if (remaining > 0) return `${countText(remaining)} ${remaining === 1 ? 'card remains' : 'cards remain'} in ${title}`;
  return available > 0 ? `Review complete for ${title}` : `No cards are available in ${title} right now.`;
}

function QueueError({ error, retry, busy }: Readonly<{ error: Error; retry: () => void; busy: boolean }>) {
  const { pathname } = useLocation();
  if (error instanceof ReviewFailure && error.kind === 'signed-out')
    return <SessionExpiredRedirect returnTo={pathname} />;
  return <LoadProblemCard title="Your cards couldn’t load" onRetry={retry} retrying={busy} />;
}
