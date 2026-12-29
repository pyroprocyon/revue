import { MessageCard } from '../../../shared/ui/MessageCard';
import { LoadProblemCard } from '../../../shared/ui/LoadProblemCard';
import './study-page.css';
import './review-result.css';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, useOutletContext, useParams } from 'react-router';
import { ArrowRight, Layers, ListEnd, RotateCcw, Trophy } from 'lucide-react';
import { DeckFailure, type DeckCard, type DeckGateway, type PracticeLogEntry } from '../../catalog/application/decks';
import { endPractice, plannedPractice, type PracticePlan } from '../../catalog/application/practicePlan';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { LIBRARY_PATH, deckPath, isPositiveLongId } from '../../../shared/navigation/paths';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { sessionSnapshot } from '../../../shared/navigation/sessionChanges';
import { indigoGlassButton, neutralGlassOutlineButton, secondaryButton } from '../../../shared/ui/buttonStyles';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import { InlineWarning } from '../../../shared/ui/InlineWarning';
import { pageTitle } from '../../../shared/ui/LayoutParts';
import { LoadingPlaceholder } from '../../../shared/ui/LoadingFeedback';
import { NavigationLink } from '../../../shared/ui/NavigationLink';
import { useActionFrame } from '../../../shared/ui/useActionFrame';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import type { StudyCard } from '../application/reviews';
import { StudySessionHeading } from './ReviewHeading';
import { SavedCard, compactRevealButton } from './SavedCard';
import { StudyCompletionPanel } from './StudyCompletionPanel';

export type PracticeGateway = Pick<DeckGateway, 'practiceCard' | 'practiceSuggestions' | 'logPractice'>;

type Outlet = { username: string; reviewHeader: HTMLElement | null };

export function PracticePage({ gateway }: Readonly<{ gateway: PracticeGateway }>) {
  const { deckId = '' } = useParams();
  const { username } = useOutletContext<Outlet>();
  const [plan] = useState(() => plannedPractice(username, sessionSnapshot(), deckId));
  useEffect(
    () => () => {
      if (plan) endPractice(plan);
    },
    [plan],
  );
  if (!plan) return <Navigate replace to={isPositiveLongId(deckId) ? deckPath(deckId) : LIBRARY_PATH} />;
  return <PracticeRun plan={plan} gateway={gateway} />;
}

type Run = {
  queue: readonly string[];
  done: number;
  practiced: ReadonlySet<string>;
  removed: number;
  step: number;
  removedNotice: boolean;
  end: 'finished' | 'deck-gone' | 'signed-out' | null;
};

function newRun(cardIds: readonly string[], step: number): Run {
  return {
    queue: cardIds,
    done: 0,
    practiced: new Set(),
    removed: 0,
    step,
    removedNotice: false,
    end: cardIds.length ? null : 'finished',
  };
}

function nextStep(run: Run, change: Partial<Run>, repeatLater = false): Run {
  const [current, ...rest] = run.queue;
  const queue = repeatLater ? [...rest, current] : rest;
  return {
    ...run,
    ...change,
    queue,
    done: run.done + 1,
    step: run.step + 1,
    end: queue.length ? null : 'finished',
  };
}

function PracticeRun({ plan, gateway }: Readonly<{ plan: PracticePlan; gateway: PracticeGateway }>) {
  const { reviewHeader } = useOutletContext<Outlet>();
  const [run, setRun] = useState(() => newRun(plan.cardIds, 0));
  const forStep = useCallback(
    (step: number, change: (current: Run) => Run) =>
      setRun((current) => (current.step === step && current.end === null ? change(current) : current)),
    [],
  );
  const onUnavailable = useCallback(
    (step: number) =>
      forStep(step, (current) => ({
        ...nextStep(current, { removed: current.removed + 1, removedNotice: true }),
        done: current.done,
      })),
    [forStep],
  );
  const onDeckGone = useCallback(
    (step: number) => forStep(step, (current) => ({ ...current, end: 'deck-gone' })),
    [forStep],
  );
  const onSignedOut = useCallback(
    (step: number) => forStep(step, (current) => ({ ...current, end: 'signed-out' })),
    [forStep],
  );

  const advance = (step: number, repeatLater = false) =>
    forStep(step, (current) => nextStep(current, { removedNotice: false }, repeatLater));

  if (run.end === 'signed-out') return <SessionExpiredRedirect returnTo={plan.returnTo} />;
  if (run.end === 'deck-gone') return <DeckGone />;
  if (run.end === 'finished') {
    return (
      <PracticeFinish
        plan={plan}
        count={run.practiced.size}
        onlyRemoved={run.removed > 0 && run.done === 0}
        onAgain={() => setRun((current) => newRun(plan.cardIds, current.step + 1))}
      />
    );
  }
  const total = run.done + run.queue.length;
  const heading = (
    <StudySessionHeading
      kind="review"
      title={plan.deckTitle}
      action={
        <NavigationLink to={plan.returnTo} back>
          Stop practice
        </NavigationLink>
      }
    />
  );
  return (
    <div className="review-flow pb-4 sm:pb-6">
      {reviewHeader ? createPortal(heading, reviewHeader) : heading}
      <progress
        aria-label="Practice progress"
        value={run.done}
        max={total}
        aria-valuetext={`${run.done} of ${total} done`}
        className="sr-only"
      />
      {run.removedNotice && (
        <output className="mb-3 block sm:mb-5">
          <InlineWarning>A card you picked is no longer in this deck, so it was skipped.</InlineWarning>
        </output>
      )}
      <PracticeStep
        key={run.step}
        plan={plan}
        gateway={gateway}
        step={run.step}
        cardId={run.queue[0]}
        label={total === 1 ? 'Practice' : `Practice ${run.done + 1} of ${total}`}
        last={run.queue.length === 1}
        onUnavailable={onUnavailable}
        onDeckGone={onDeckGone}
        onSignedOut={onSignedOut}
        onRevealed={(cardId) =>
          setRun((current) =>
            current.practiced.has(cardId) ? current : { ...current, practiced: new Set(current.practiced).add(cardId) },
          )
        }
        onSkip={() => advance(run.step)}
        onNext={() => advance(run.step)}
        onRepeat={() => advance(run.step, true)}
      />
    </div>
  );
}

/**
 * Reads the card as it is now. `null` means it left the deck. A refusal with `not-found` means the deck itself is gone,
 * because the card read cannot tell a missing card from a missing deck.
 */
async function readPracticeCard(
  gateway: PracticeGateway,
  plan: PracticePlan,
  cardId: string,
  signal: AbortSignal,
): Promise<DeckCard | null> {
  try {
    return await gateway.practiceCard(plan.username, plan.deckId, cardId, signal);
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
  try {
    await gateway.practiceSuggestions(plan.username, plan.deckId, signal);
  } catch (error) {
    if (isNotFound(error) || isSignedOut(error)) throw error;
  }
  return null;
}

const isNotFound = (error: unknown) => error instanceof DeckFailure && error.reason === 'not-found';
const isSignedOut = (error: unknown) => error instanceof DeckFailure && error.reason === 'signed-out';

type StepProps = Readonly<{
  plan: PracticePlan;
  gateway: PracticeGateway;
  step: number;
  cardId: string;
  label: string;
  last: boolean;
  onUnavailable: (step: number) => void;
  onDeckGone: (step: number) => void;
  onSignedOut: (step: number) => void;
  onRevealed: (cardId: string) => void;
  onSkip: () => void;
  onNext: () => void;
  onRepeat: () => void;
}>;

/** A new step reads the card again, so a repeat sees the card as it is now. */
function PracticeStep({
  plan,
  gateway,
  step,
  cardId,
  label,
  last,
  onUnavailable,
  onDeckGone,
  onSignedOut,
  onRevealed,
  onSkip,
  onNext,
  onRepeat,
}: StepProps) {
  const question = useQuery({
    queryKey: deckKeys.practiceCard(plan.username, plan.deckId, cardId, step),
    queryFn: ({ signal }) => readPracticeCard(gateway, plan, cardId, signal),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const unavailable = question.data === null;
  const deckGone = isNotFound(question.error);
  const signedOut = isSignedOut(question.error);
  useEffect(() => {
    if (unavailable) onUnavailable(step);
    else if (deckGone) onDeckGone(step);
    else if (signedOut) onSignedOut(step);
  }, [unavailable, deckGone, signedOut, step, onUnavailable, onDeckGone, onSignedOut]);

  const card = question.data;
  if (!card) {
    if (!question.isError || deckGone || signedOut) {
      return (
        <WhenSlow>
          <LoadingPlaceholder kind="study">Loading your card…</LoadingPlaceholder>
        </WhenSlow>
      );
    }
    return (
      <LoadProblemCard
        title="This card couldn’t load"
        onRetry={() => void question.refetch()}
        retrying={question.isFetching}
      />
    );
  }

  // A lost entry only weakens the log, while a retry could add it twice, so a failure is ignored.
  const log = (entry: PracticeLogEntry) =>
    void gateway.logPractice(plan.username, plan.deckId, card.id, entry).catch(() => undefined);
  const studyCard: StudyCard = { ...card, setTitle: plan.deckTitle, publisherName: null, version: 0 };
  const controls = <PracticeControls last={last} onRepeat={onRepeat} onNext={onNext} />;
  return (
    <SavedCard
      card={studyCard}
      position={{ index: 0, total: 1 }}
      positionLabel={label}
      measuredControls={<PracticeControls last={last} onRepeat={() => undefined} onNext={() => undefined} />}
      renderRevealActions={(showAnswer) => (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              log({ contentVersion: card.contentVersion, outcome: 'SKIPPED' });
              onSkip();
            }}
            className={`${neutralGlassOutlineButton} ${compactRevealButton}`}
          >
            Skip
          </button>
          <button
            type="button"
            onClick={() => {
              onRevealed(card.id);
              log({ contentVersion: card.contentVersion, outcome: 'REVEALED', ...showAnswer('ANSWERED') });
            }}
            className={`${indigoGlassButton} ${compactRevealButton}`}
          >
            Show answer
          </button>
        </div>
      )}
      renderControls={() => controls}
    />
  );
}

function PracticeControls({
  last,
  onRepeat,
  onNext,
}: Readonly<{ last: boolean; onRepeat: () => void; onNext: () => void }>) {
  return (
    <fieldset className="review-ratings min-w-0 text-left">
      <legend className="text-label font-semibold">Practice only. Your schedule won’t change.</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={onRepeat} className={`${neutralGlassOutlineButton} min-w-0 flex-[1_1_9.5rem]`}>
          <ListEnd aria-hidden="true" className="size-4 shrink-0" />
          Repeat later
        </button>
        <button type="button" onClick={onNext} className={`${indigoGlassButton} min-w-0 flex-[1_1_9.5rem]`}>
          {last ? 'Finish' : 'Next card'}
          {!last && <ArrowRight aria-hidden="true" className="size-5 shrink-0" />}
        </button>
      </div>
    </fieldset>
  );
}

type PracticeFinishProps = Readonly<{
  plan: PracticePlan;
  count: number;
  onlyRemoved: boolean;
  onAgain: () => void;
}>;

function PracticeFinish(props: PracticeFinishProps) {
  return props.count > 0 ? <PracticeDone {...props} /> : <NothingPracticed {...props} />;
}

function finishStatus(onlyRemoved: boolean) {
  return onlyRemoved ? 'The cards you picked are no longer in this deck.' : 'Your schedule and ratings didn’t change.';
}

function PracticeFinishActions({ plan, onlyRemoved, onAgain }: Omit<PracticeFinishProps, 'count'>) {
  return (
    <>
      {!onlyRemoved && (
        <button type="button" onClick={onAgain} className={secondaryButton}>
          <RotateCcw aria-hidden="true" className="size-5 shrink-0" />
          Practice again
        </button>
      )}
      <Link to={plan.returnTo} className={`${indigoGlassButton} max-w-full`}>
        <span className="min-w-0 wrap-anywhere">Back to {plan.deckTitle}</span>
        <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
      </Link>
    </>
  );
}

function NothingPracticed({ onlyRemoved, ...finish }: PracticeFinishProps) {
  const heading = useFocusOnMount<HTMLHeadingElement>();
  return (
    <MessageCard
      as="section"
      icon={Layers}
      title="No cards practiced"
      heading="h1"
      headingRef={heading.ref}
      className="review-result screen-enter mt-3"
      actions={<PracticeFinishActions {...finish} onlyRemoved={onlyRemoved} />}
    >
      {finishStatus(onlyRemoved)}
    </MessageCard>
  );
}

function PracticeDone({ count, onlyRemoved, ...finish }: PracticeFinishProps) {
  const heading = useFocusOnMount<HTMLHeadingElement>();
  const actionFrame = useRef<HTMLDivElement>(null);
  useActionFrame(actionFrame);
  return (
    <StudyCompletionPanel
      className="review-result review-completion"
      summary={
        <div className="review-completion-summary">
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
          <div className="min-w-0 wrap-anywhere">
            <h1 className={`mb-1 ${pageTitle} lg:text-title-lg`}>Practice done</h1>
            <h2 {...heading} className="text-body font-medium outline-none">
              {cardCountLabel(count)} practiced
            </h2>
            <p className="review-completion-status">{finishStatus(onlyRemoved)}</p>
          </div>
        </div>
      }
    >
      <div className="review-completion-details review-completion-follow">
        <div ref={actionFrame} className="review-completion-actions review-dock">
          <PracticeFinishActions {...finish} onlyRemoved={onlyRemoved} />
        </div>
      </div>
    </StudyCompletionPanel>
  );
}

function DeckGone() {
  const { ref } = useFocusOnMount<HTMLHeadingElement>();
  return (
    <MessageCard
      icon={Layers}
      title="This deck isn’t in your Library"
      heading="h1"
      headingRef={ref}
      className="screen-enter mt-3"
      actions={
        <Link to={LIBRARY_PATH} className={indigoGlassButton}>
          Back to Library
          <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
        </Link>
      }
    >
      Practice ended. Your schedule and ratings didn’t change.
    </MessageCard>
  );
}
