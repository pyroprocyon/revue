import './study-page.css';
import './review-result.css';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, useOutletContext, useParams } from 'react-router';
import { ArrowRight, Layers, ListEnd, RotateCcw, Trophy } from 'lucide-react';
import { DeckFailure, type DeckCard, type DeckGateway } from '../../catalog/application/decks';
import { endPractice, plannedPractice, type PracticePlan } from '../../catalog/application/practicePlan';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { LIBRARY_PATH, deckPath, isPositiveLongId } from '../../../shared/navigation/paths';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { sessionSnapshot } from '../../../shared/navigation/sessionChanges';
import { indigoGlassButton, neutralOutlineButton, secondaryButton } from '../../../shared/ui/buttonStyles';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import { ReadActionButton, ReadProblemMessage } from '../../../shared/ui/InlineRetryPanel';
import { InlineWarning } from '../../../shared/ui/InlineWarning';
import { pageTitle } from '../../../shared/ui/LayoutParts';
import { LoadingPlaceholder } from '../../../shared/ui/LoadingFeedback';
import { NavigationLink } from '../../../shared/ui/NavigationLink';
import { useActionFrame } from '../../../shared/ui/useActionFrame';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import type { StudyCard } from '../application/reviews';
import { StudySessionHeading } from './ReviewHeading';
import { statusPanel } from './reviewPresentation';
import { SavedCard, compactRevealButton } from './SavedCard';
import { StudyCompletionPanel } from './StudyCompletionPanel';

export type PracticeGateway = Pick<DeckGateway, 'practiceCard' | 'practiceSuggestions'>;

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
  signal?: AbortSignal,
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
  const [edited, setEdited] = useState<DeckCard | null>(null);
  const [reveal, setReveal] = useState<'idle' | 'checking' | 'failed'>('idle');
  const revealRead = useRef<AbortController | null>(null);
  useEffect(() => () => revealRead.current?.abort(), []);
  const unavailable = question.data === null;
  const deckGone = isNotFound(question.error);
  const signedOut = isSignedOut(question.error);
  useEffect(() => {
    if (unavailable) onUnavailable(step);
    else if (deckGone) onDeckGone(step);
    else if (signedOut) onSignedOut(step);
  }, [unavailable, deckGone, signedOut, step, onUnavailable, onDeckGone, onSignedOut]);

  const card = edited ?? question.data;
  if (!card) {
    if (!question.isError || deckGone || signedOut) {
      return (
        <WhenSlow>
          <LoadingPlaceholder kind="study">Loading your card…</LoadingPlaceholder>
        </WhenSlow>
      );
    }
    return (
      <div className={statusPanel}>
        <ReadProblemMessage>This card couldn’t load. Check your connection and try again.</ReadProblemMessage>
        <ReadActionButton
          onClick={() => void question.refetch()}
          disabled={question.isFetching}
          label={question.isFetching ? 'Trying again…' : 'Try again'}
          className={`${indigoGlassButton} mt-4`}
        />
      </div>
    );
  }

  async function checkThenReveal(shown: DeckCard, showAnswer: () => void) {
    if (revealRead.current) return;
    const read = new AbortController();
    revealRead.current = read;
    setReveal('checking');
    try {
      const current = await readPracticeCard(gateway, plan, shown.id, read.signal);
      if (read.signal.aborted || sessionSnapshot() !== plan.session) return;
      setReveal('idle');
      if (current === null) onUnavailable(step);
      else if (current.contentVersion !== shown.contentVersion) setEdited(current);
      else {
        onRevealed(current.id);
        showAnswer();
      }
    } catch (error) {
      if (read.signal.aborted || sessionSnapshot() !== plan.session) return;
      if (isNotFound(error)) onDeckGone(step);
      else if (isSignedOut(error)) onSignedOut(step);
      else setReveal('failed');
    } finally {
      if (revealRead.current === read) revealRead.current = null;
    }
  }

  const studyCard: StudyCard = { ...card, setTitle: plan.deckTitle, publisherName: null, version: 0 };
  const controls = <PracticeControls last={last} onRepeat={onRepeat} onNext={onNext} />;
  return (
    <>
      {edited && (
        <output className="mb-3 block sm:mb-5">
          <InlineWarning>This card was edited, so here’s the updated question.</InlineWarning>
        </output>
      )}
      <SavedCard
        key={`${card.id}:${card.contentVersion}`}
        card={studyCard}
        position={{ index: 0, total: 1 }}
        positionLabel={label}
        measuredControls={<PracticeControls last={last} onRepeat={() => undefined} onNext={() => undefined} />}
        renderRevealActions={(showAnswer) => (
          <div className="grid gap-2">
            {reveal === 'failed' && (
              <ReadProblemMessage>The answer couldn’t load. Check your connection and try again.</ReadProblemMessage>
            )}
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={onSkip} className={`${neutralOutlineButton} ${compactRevealButton}`}>
                Skip
              </button>
              <button
                type="button"
                aria-busy={reveal === 'checking'}
                onClick={() => void checkThenReveal(card, () => showAnswer('ANSWERED'))}
                className={`${indigoGlassButton} ${compactRevealButton}`}
              >
                Show answer
              </button>
            </div>
          </div>
        )}
        renderControls={() => controls}
      />
    </>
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
        <button type="button" onClick={onRepeat} className={`${neutralOutlineButton} min-w-0 flex-[1_1_9.5rem]`}>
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

function PracticeFinish({
  plan,
  count,
  onlyRemoved,
  onAgain,
}: Readonly<{ plan: PracticePlan; count: number; onlyRemoved: boolean; onAgain: () => void }>) {
  const heading = useFocusOnMount<HTMLHeadingElement>();
  const celebrated = count > 0;
  const actionFrame = useRef<HTMLDivElement>(null);
  useActionFrame(actionFrame, celebrated);
  const CountHeading = celebrated ? 'h2' : 'h1';
  const status = onlyRemoved
    ? 'The cards you picked are no longer in this deck.'
    : 'Your schedule and ratings didn’t change.';
  return (
    <StudyCompletionPanel
      className={`review-result ${celebrated ? 'review-completion' : 'screen-enter result-panel mt-3'}`}
      summary={
        <div className={celebrated ? 'review-completion-summary' : undefined}>
          {celebrated ? (
            <div className="review-celebration" aria-hidden="true">
              <span className="review-celebration-mark">
                <Trophy className="size-[1.875rem]" strokeWidth={1.9} />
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
          ) : (
            <span className="mb-6 grid size-14 place-items-center rounded-control bg-accent-soft text-accent">
              <Layers aria-hidden="true" className="size-7" />
            </span>
          )}
          <div className="min-w-0 wrap-anywhere">
            {celebrated && <h1 className={`mb-1 ${pageTitle} sm:text-title-lg`}>Practice done</h1>}
            <CountHeading
              {...heading}
              className={celebrated ? 'text-body font-medium outline-none' : 'text-title font-bold outline-none'}
            >
              {celebrated ? `${cardCountLabel(count)} practiced` : 'No cards practiced'}
            </CountHeading>
            <p className={celebrated ? 'review-completion-status' : 'mt-3 text-body text-muted'}>{status}</p>
          </div>
        </div>
      }
    >
      <div className={`review-completion-details ${celebrated ? 'review-completion-follow' : 'mt-4 space-y-4'}`}>
        <div
          ref={actionFrame}
          className={celebrated ? 'review-completion-actions review-dock' : 'flex flex-wrap gap-3'}
        >
          <Link to={plan.returnTo} className={`${indigoGlassButton} max-w-full`}>
            <span className="min-w-0 wrap-anywhere">Back to {plan.deckTitle}</span>
            <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
          </Link>
          {!onlyRemoved && (
            <button type="button" onClick={onAgain} className={secondaryButton}>
              <RotateCcw aria-hidden="true" className="size-5 shrink-0" />
              Practice again
            </button>
          )}
        </div>
      </div>
    </StudyCompletionPanel>
  );
}

function DeckGone() {
  const heading = useFocusOnMount<HTMLHeadingElement>();
  return (
    <div className={`${statusPanel} screen-enter mt-3`}>
      <h1 {...heading} className="text-title font-bold outline-none">
        This deck isn’t in your Library
      </h1>
      <p className="mt-3 text-body text-muted">Practice ended. Your schedule and ratings didn’t change.</p>
      <Link to={LIBRARY_PATH} className={`${indigoGlassButton} mt-6`}>
        Back to Library
        <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
      </Link>
    </div>
  );
}
