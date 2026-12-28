import './study-page.css';
import { DisclosureChevron, disclosureRow } from '../../../shared/ui/Disclosure';
import { rateTrial, startTrial, trialSummary } from '../domain/trialSession';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, BookOpen } from 'lucide-react';
import { useEffect, useId, useState, type ComponentType, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { PublicContentReader, PublicSet, TrialCard, TrialCards } from '../../catalog/application/publicContent';
import {
  canRecheckTrial,
  publicContentKeys,
  trialCardsQuery,
  trialConflictsWithPreview,
  type PublicContentRead,
} from '../../catalog/application/publicContentQueries';
import { TRIAL_CARD_COUNT } from '../../../shared/product/studyRules';
import { cardNoun } from '../../../shared/ui/cardCount';
import { blueAccentButton, secondaryButton } from '../../../shared/ui/buttonStyles';
import { BackButton, HomeLink } from '../../../shared/ui/HeaderLinks';
import { LoadFailed } from '../../../shared/ui/LoadFailed';
import { LoadingScreen, MessageScreen } from '../../../shared/ui/MessageScreen';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';
import { PageLayout } from '../../../shared/ui/PageLayout';
import { ButtonRow } from '../../../shared/ui/LayoutParts';
import { StudyLayout } from '../../../shared/ui/StudyLayout';
import { countTrialFinish, countTrialStart } from '../../../shared/funnel/stepCounts';
import { useReviewerShown } from '../../../shared/funnel/useReviewerShown';
import { usePublicSession } from '../../../shared/navigation/publicSession';
import { routeState } from '../../../shared/navigation/routeState';
import { SETS_PATH, setPath } from '../../../shared/navigation/paths';
import { AnsweredCards } from './AnsweredCards';
import { FlashCard } from './FlashCard';
import { RatingButtons } from './RatingButtons';
import { StudySessionHeading } from './ReviewHeading';
import { StudyCompletionPanel } from './StudyCompletionPanel';
import { RATINGS, RecallMeter, type Rating } from './ratings';

const trialPrimaryButton = `${blueAccentButton} [--focus-ring-color:var(--color-saved-set)]`;

type TrialPageProps = Readonly<{
  reader: Pick<PublicContentReader, 'trialCards'>;
  SaveOffer: ComponentType<{ shareCode: string; setKey: string }>;
}>;

/** "Try 5 cards": a set's first five cards, practiced in the browser and never saved. */
export function TrialPage({ reader, SaveOffer }: TrialPageProps) {
  const { setKey = '' } = useParams();
  const { trialPreviewKey } = routeState(useLocation());
  return <TrialEntry key={setKey} setKey={setKey} reader={reader} SaveOffer={SaveOffer} previewKey={trialPreviewKey} />;
}

function TrialEntry({
  setKey,
  reader,
  SaveOffer,
  previewKey,
}: TrialPageProps & Readonly<{ setKey: string; previewKey?: string }>) {
  const queryClient = useQueryClient();
  const [preview] = useState(() =>
    previewKey === undefined
      ? undefined
      : queryClient.getQueryData<PublicContentRead<PublicSet | null>>(publicContentKeys.set(previewKey)),
  );
  const trialCards = useQuery(trialCardsQuery(reader, setKey));
  const trialRead = trialCards.data;
  const needsFreshCards =
    trialRead !== undefined &&
    preview !== undefined &&
    (preview.value === null || preview.value.setKey === setKey) &&
    ((preview.value?.trialAvailable === true && trialRead.finished < preview.started) ||
      trialConflictsWithPreview(trialRead, preview.finished, preview.value));
  const refetchTrial = trialCards.refetch;
  const recheckTrial =
    needsFreshCards && trialCards.fetchStatus === 'idle' && canRecheckTrial(trialCards.error, preview.finished);
  useEffect(() => {
    if (recheckTrial) void refetchTrial({ cancelRefetch: false });
  }, [recheckTrial, refetchTrial]);

  if (trialCards.isPending || recheckTrial || (needsFreshCards && trialCards.fetchStatus !== 'idle')) {
    return (
      <LoadingScreen
        trial
        text="Loading the cards…"
        top={<TrialHeader setKey={setKey} title={preview?.value?.title ?? 'Try 5 cards'} />}
      />
    );
  }
  if (trialCards.isLoadingError || needsFreshCards) {
    return (
      <LoadFailed
        onRetry={() => void trialCards.refetch()}
        retrying={trialCards.isFetching}
        retryButtonClassName={trialPrimaryButton}
      />
    );
  }
  if (trialCards.data.value === null) {
    return (
      <MessageScreen
        title={`The ${TRIAL_CARD_COUNT}-card trial isn’t available right now`}
        icon={BookOpen}
        action={<SetLinks setKey={setKey} primary="back-to-set" />}
      >
        Choose another reviewer to try instead.
      </MessageScreen>
    );
  }
  return <Trial setKey={setKey} initialContent={trialCards.data.value} SaveOffer={SaveOffer} />;
}

function Trial({
  setKey,
  initialContent,
  SaveOffer,
}: Pick<TrialPageProps, 'SaveOffer'> & Readonly<{ setKey: string; initialContent: TrialCards }>) {
  // A running trial keeps its starting batch, even when the query refreshes for the next visit.
  const [trial, setTrial] = useState(() => ({
    content: initialContent,
    session: startTrial(initialContent.cards.length),
  }));
  useReviewerShown(setKey);
  const { content, session } = trial;
  const { ratings } = session;
  const cardCount = content.cards.length;
  const cardIndex = ratings.length;

  if (cardIndex === cardCount) {
    return (
      <TrialFinished
        setKey={setKey}
        cards={content.cards}
        ratings={ratings}
        saveOffer={content.saveAllowed && <SaveOffer shareCode={content.shareCode} setKey={setKey} />}
      />
    );
  }
  const card = content.cards[cardIndex];

  function rate(rating: Rating) {
    if (cardIndex === 0) countTrialStart(setKey);
    if (cardIndex === cardCount - 1) countTrialFinish(setKey);
    setTrial((current) => ({ ...current, session: rateTrial(current.session, rating) }));
  }

  return (
    <StudyLayout top={<TrialHeader setKey={setKey} title={content.setTitle} />} trial>
      <h1 className="sr-only">Try {cardCount} cards</h1>
      <div data-trial className="review-flow loading-reveal pt-(--review-card-top-gap) pb-4 sm:pb-6">
        {/* A new key per card, so each card starts on its front instead of turning back over. */}
        <FlashCard
          key={card.key}
          card={card}
          publisherName={content.publisherName}
          position={{ index: cardIndex, total: cardCount }}
          ratingControls={<RatingButtons onRate={rate} />}
        />
      </div>
    </StudyLayout>
  );
}

function TrialHeader({ setKey, title }: Readonly<{ setKey: string; title: string }>) {
  return (
    <StudySessionHeading
      kind="trial"
      title={title}
      subtitle="Trial · Progress isn’t saved"
      action={<BackButton label="Exit trial" fallbackPath={setPath(setKey)} className="trial-exit" />}
    />
  );
}

type TrialFinishedProps = {
  setKey: string;
  cards: TrialCard[];
  ratings: readonly Rating[];
  saveOffer: ReactNode;
};

/** The end of the trial: each card with its rating and when an account would show it again. */
function TrialFinished({ setKey, cards, ratings, saveOffer }: Readonly<TrialFinishedProps>) {
  const session = usePublicSession();
  const [lastLink] = useState<SetLink>(() => (session === 'signed-in' ? 'details' : 'browse'));
  const primaryLinkBySession = {
    checking: undefined,
    'signed-in': 'back-to-set',
    'signed-out': 'another-set',
  } as const;
  const heading = useFocusOnMount<HTMLHeadingElement>();
  const groups = trialSummary(cards, ratings);
  return (
    <PageLayout top={<HomeLink />} fadesIn={false}>
      <StudyCompletionPanel
        as="div"
        className="trial-result pearl-card-finish mx-auto w-full max-w-study overflow-clip rounded-card"
        summary={
          <header className="trial-result-heading p-compact-gutter sm:p-6">
            <div className="flex flex-wrap items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full reviewer-glass-icon text-saved-set">
                <Flag aria-hidden="true" size={24} />
              </span>
              <h1
                {...heading}
                className="min-w-0 text-title-sm font-bold tracking-tight text-balance wrap-anywhere outline-none sm:text-title"
              >
                You practiced {cards.length} cards.
              </h1>
            </div>
            <p className="mt-2 text-body text-muted @min-[34rem]:mt-1 @min-[34rem]:ml-13 dark:text-ink">
              This practice wasn’t saved.
            </p>
            <AnsweredCards cards={cards} ratings={ratings} />
          </header>
        }
        actions={
          <div className="trial-result-actions border-t border-line px-compact-gutter py-3 sm:px-6">
            <ButtonRow>
              <SetLinks setKey={setKey} primary={saveOffer ? 'none' : primaryLinkBySession[session]} last={lastLink} />
            </ButtonRow>
          </div>
        }
      >
        {saveOffer}
        <section aria-label="Example schedule" className="border-t border-line px-compact-gutter pt-4 sm:px-6">
          <h2 className="mb-2 text-section font-bold">Example schedule</h2>
          {groups.map((group, index) => (
            <ReviewTimingGroup key={group.when} when={group.when} cards={group.cards} first={index === 0} />
          ))}
        </section>
      </StudyCompletionPanel>
    </PageLayout>
  );
}

type ReviewedCard = {
  card: TrialCard;
  rating: Rating;
};

type ReviewTimingGroupProps = {
  when: string;
  cards: ReviewedCard[];
  first: boolean;
};

function ReviewTimingGroup({ when, cards, first }: Readonly<ReviewTimingGroupProps>) {
  const headingId = useId();
  return (
    <details open={first} className="group border-t border-line">
      <summary className={`trial-timing-summary ${disclosureRow} gap-2 py-2 wrap-anywhere font-semibold`}>
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span id={headingId}>{when}</span>
          <span className="text-label text-muted">
            {cards.length} {cardNoun(cards.length)}
          </span>
        </span>
        <DisclosureChevron className="ml-auto text-muted" />
      </summary>
      <ul aria-labelledby={headingId} className="divide-y divide-line">
        {cards.map(({ card, rating }) => (
          <SummaryCardRow key={card.key} question={card.question} rating={rating} />
        ))}
      </ul>
    </details>
  );
}

function SummaryCardRow({ question, rating }: Readonly<{ question: string; rating: Rating }>) {
  return (
    <li className="flex items-start gap-3 py-3">
      <span
        className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-inset rating-glass ${RATINGS[rating].paletteClass}`}
      >
        <RecallMeter rating={rating} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-label wrap-anywhere font-semibold text-ink">{question}</p>
        <p className="mt-0.5 text-label text-muted">{RATINGS[rating].label}</p>
      </div>
    </li>
  );
}

type SetLink = 'browse' | 'details';

type SetLinksProps = {
  setKey: string;
  /** Undefined while the session is unknown. A save offer above takes the emphasis from both links. */
  primary?: 'another-set' | 'back-to-set' | 'none';
  last?: SetLink;
};

function SetLinks({
  setKey,
  primary,
  last = primary === 'back-to-set' ? 'details' : 'browse',
}: Readonly<SetLinksProps>) {
  const { fromPublished } = routeState(useLocation());
  const navigate = useNavigate();
  if (fromPublished) {
    return (
      <>
        <button type="button" className={secondaryButton} onClick={() => void navigate(-1)}>
          View topic details
        </button>
        <button
          type="button"
          className={primary === 'none' ? secondaryButton : trialPrimaryButton}
          onClick={() => void navigate(-2)}
        >
          Browse reviewers
        </button>
      </>
    );
  }
  const browse = (
    <Link key="browse" to={SETS_PATH} className={primary === 'another-set' ? trialPrimaryButton : secondaryButton}>
      Browse reviewers
    </Link>
  );
  const details = (
    <Link
      key="details"
      to={setPath(setKey)}
      className={primary === 'back-to-set' ? trialPrimaryButton : secondaryButton}
    >
      View topic details
    </Link>
  );
  return last === 'details' ? [browse, details] : [details, browse];
}
