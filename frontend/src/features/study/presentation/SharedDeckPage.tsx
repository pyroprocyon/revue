import './study-page.css';
import './shared-deck.css';
import { useQuery } from '@tanstack/react-query';
import { Check, Link2, Link2Off, Share2 } from 'lucide-react';
import { useEffect, useId, useState, type ComponentProps, type ComponentType, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { Deck } from '../../catalog/application/decks';
import type { PublicContentReader } from '../../catalog/application/publicContent';
import { publicCatalogRetry, publicContentKeys } from '../../catalog/application/publicContentQueries';
import type { SharedDeck } from '../../catalog/application/sharedDeck';
import { countTrialFinish, countTrialStart, NO_REVIEWER, noteSharedDeckShown } from '../../../shared/funnel/stepCounts';
import { setSharePath, SETS_PATH } from '../../../shared/navigation/paths';
import { routeState, TRYING_DECK } from '../../../shared/navigation/routeState';
import { indigoGlassOutlineButton, secondaryButton, textLinkTarget } from '../../../shared/ui/buttonStyles';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { HomeLink, ReviewerCatalogLink } from '../../../shared/ui/HeaderLinks';
import { LoadFailed } from '../../../shared/ui/LoadFailed';
import { LoadingScreen } from '../../../shared/ui/MessageScreen';
import { MessageCard } from '../../../shared/ui/MessageCard';
import { PageLayout } from '../../../shared/ui/PageLayout';
import { StudyLayout } from '../../../shared/ui/StudyLayout';
import { SupportLink } from '../../../shared/ui/SupportLink';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';
import { usePageTitle } from '../../../shared/ui/usePageTitle';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { rateTrial, sampleRatings, startTrial, trialSummary } from '../domain/trialSession';
import { DeckCopyButton } from './DeckCopyButton';
import { coverButton, DeckCover, TryButton } from './DeckCover';
import type { ExamPictureProps } from './LinkedExamOffer';
import { KeepDeckOffer } from './KeepDeckOffer';
import { TrialResultHeading, TrialResultPanel } from './TrialResult';
import { TrialScreen } from './TrialScreen';
import { RATINGS, RecallMeter, type Rating } from './ratings';
import { useDeckCopy, type DeckCopy } from './useDeckCopy';

type SharedDeckPageProps = Readonly<{
  reader: Pick<PublicContentReader, 'sharedDeck' | 'sharedDeckVisit'>;
  saveCopy: (code: string) => Promise<Deck>;
  readSignupPaused: (signal: AbortSignal) => Promise<boolean>;
  /** Draws the sheet that opens over a saved copy, while the student reads. */
  ExamOfferAhead: ComponentType<ExamPictureProps>;
}>;

/** A classmate's deck at /s/:shareCode. It opens on the deck's cover, then five cards to try, and nothing is saved. */
export function SharedDeckPage(services: SharedDeckPageProps) {
  const { shareCode = '' } = useParams();
  return (
    <div key={shareCode} className="shared-deck">
      <SharedDeckEntry code={shareCode} {...services} />
    </div>
  );
}

function SharedDeckEntry({
  code,
  reader,
  saveCopy,
  readSignupPaused,
  ExamOfferAhead,
}: SharedDeckPageProps & Readonly<{ code: string }>) {
  const location = useLocation();
  const { pathname } = location;
  // A page of its own in the history, so Back leaves the trial for the cover, not for the chat the link came from.
  const { tryingDeck } = routeState(location);
  const navigate = useNavigate();
  const [tried, setTried] = useState(false);
  const deck = useQuery({
    queryKey: publicContentKeys.sharedDeck(code),
    queryFn: () => reader.sharedDeck(code),
    gcTime: 0,
    // A trial that is open can finish after the link is turned off.
    staleTime: Infinity,
    ...publicCatalogRetry,
  });
  const copy = useDeckCopy({
    code,
    deck: deck.data,
    readVisit: reader.sharedDeckVisit,
    saveCopy,
    leavesTrial: tryingDeck === true,
  });
  usePageTitle(deck.data?.title);
  const shown = Boolean(deck.data);
  useEffect(() => {
    if (shown) noteSharedDeckShown(pathname);
  }, [shown, pathname]);

  if (deck.isPending) return <LoadingScreen trial text="Loading the deck…" />;
  if (deck.isError) return <LoadFailed onRetry={() => void deck.refetch()} retrying={deck.isFetching} />;
  if (deck.data === null) return <LinkIsOff />;
  const { nextTest } = deck.data;
  const canSave = copy.ownership.kind === 'guest' || copy.ownership.kind === 'unsaved';
  const examOfferAhead = canSave && nextTest && (
    <ExamOfferAhead deck={deck.data} cardCount={deck.data.cardCount} test={nextTest} />
  );
  if (deck.data.cards.length === 0) return <ShortDeck deck={deck.data} copy={copy} />;
  if (tryingDeck)
    return (
      <DeckTrial deck={deck.data} copy={copy} readSignupPaused={readSignupPaused} examOfferAhead={examOfferAhead} />
    );
  const owned = copy.ownership.kind === 'own';
  return (
    <>
      <CoverScreen
        deck={deck.data}
        owned={owned}
        headerAction={
          <DeckCopyButton
            deck={deck.data}
            copy={copy}
            className={`${indigoGlassOutlineButton} ml-auto shrink-0 whitespace-nowrap max-[21rem]:px-3!`}
          />
        }
        note={owned ? 'Your classmates see this first' : 'No account needed'}
        problem={copy.problem}
        action={
          <TryButton
            cardCount={deck.data.cards.length}
            takesFocus={tried}
            unavailable={copy.saving}
            onTry={() => {
              setTried(true);
              void navigate(pathname, { state: TRYING_DECK });
            }}
          />
        }
      />
      {examOfferAhead}
    </>
  );
}

type DeckVisitProps = Readonly<{ deck: SharedDeck; copy: DeckCopy }>;

function DeckTrial({
  deck,
  copy,
  readSignupPaused,
  examOfferAhead,
}: DeckVisitProps & Pick<SharedDeckPageProps, 'readSignupPaused'> & Readonly<{ examOfferAhead: ReactNode }>) {
  const { cards } = deck;
  // Asked with the first card, so the offer after the last one doesn't change on screen.
  const signupPaused = useQuery({
    queryKey: ['signup-paused'],
    queryFn: ({ signal }) => readSignupPaused(signal),
    enabled: copy.ownership.kind === 'guest',
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  });
  const [trial, setTrial] = useState(() => startTrial(cards.length));
  const { ratings } = trial;
  const index = ratings.length;
  const resultWith = (shownRatings: readonly Rating[]) => (
    <PublicDeckLayout code={deck.code}>
      <DeckTrialFinished deck={deck} copy={copy} ratings={shownRatings} signupPaused={signupPaused.data === true} />
    </PublicDeckLayout>
  );
  if (index === cards.length)
    return (
      <>
        {resultWith(ratings)}
        {examOfferAhead}
      </>
    );
  const card = cards[index];

  function rate(rating: Rating) {
    if (index === 0) countTrialStart(NO_REVIEWER);
    if (index === cards.length - 1) countTrialFinish(NO_REVIEWER);
    setTrial((current) => rateTrial(current, rating));
  }

  return (
    <TrialScreen
      title={deck.title}
      exitPath={setSharePath(deck.code)}
      card={{ ...card, source: null }}
      publisherName={null}
      position={{ index, total: cards.length }}
      onRate={rate}
      resultAhead={resultWith(sampleRatings(cards.length))}
    />
  );
}

function DeckTrialFinished({
  deck,
  copy,
  ratings,
  signupPaused,
}: DeckVisitProps & Readonly<{ ratings: readonly Rating[]; signupPaused: boolean }>) {
  const groups = trialSummary(deck.cards, ratings);
  return (
    <TrialResultPanel
      summary={
        <TrialResultHeading cardCount={deck.cards.length}>
          <section aria-label="Example schedule" className="example-schedule">
            <h2 className="text-label font-semibold">Example schedule</h2>
            <dl>
              {groups.map(({ when, cards }) => (
                <div key={when}>
                  <dt>{when}</dt>
                  <dd>
                    {cards.map(({ card, rating }) => (
                      <RatingTile key={card.key} rating={rating} />
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </TrialResultHeading>
      }
      actions={<SendToClassmate deck={deck} />}
    >
      <KeepDeckOffer deck={deck} copy={copy} signupPaused={signupPaused} />
    </TrialResultPanel>
  );
}

function RatingTile({ rating }: Readonly<{ rating: Rating }>) {
  const { label, paletteClass } = RATINGS[rating];
  return (
    <span className={`grid size-8 shrink-0 place-items-center rounded-inset rating-glass ${paletteClass}`}>
      <RecallMeter rating={rating} />
      <span className="sr-only">{label}</span>
    </span>
  );
}

function SendToClassmate({ deck }: Readonly<{ deck: SharedDeck }>) {
  const { canShare, copied, failed, message, copy, share } = useShareLink(deck.title);
  const link = new URL(setSharePath(deck.code), window.location.origin).href;
  const titleId = useId();
  const buttonId = useId();
  const CopyIcon = copied ? Check : Link2;
  const Icon = canShare ? Share2 : CopyIcon;
  const copyLabel = copied ? 'Copied' : 'Copy link';
  return (
    <div className="border-t border-line px-compact-gutter py-3 sm:px-6 sm:py-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-[1_1_8rem] wrap-anywhere">
          <h2 id={titleId} className="text-body font-semibold text-balance">
            Send to a classmate
          </h2>
          <p className="text-label text-balance text-muted">They try the same {deck.cards.length} cards</p>
        </div>
        <button
          id={buttonId}
          type="button"
          aria-labelledby={`${buttonId} ${titleId}`}
          className={`${indigoGlassOutlineButton} px-4!`}
          onClick={() => void (canShare ? share(link) : copy(link))}
        >
          <Icon aria-hidden="true" size={20} className="shrink-0" />
          {canShare ? 'Share' : copyLabel}
        </button>
      </div>
      <output className={failed ? 'mt-2 block wrap-anywhere text-label text-muted' : 'sr-only'}>{message}</output>
    </div>
  );
}

function CoverScreen({
  deck,
  owned,
  headerAction,
  note,
  problem,
  action,
  children,
}: ComponentProps<typeof DeckCover> & Readonly<{ headerAction: ReactNode; children?: ReactNode }>) {
  return (
    <StudyLayout
      top={
        <>
          <HomeLink />
          {headerAction}
        </>
      }
      trial
      showsLogo
    >
      <DeckCover deck={deck} owned={owned} note={note} problem={problem} action={action} />
      {children}
    </StudyLayout>
  );
}

function ShortDeck({ deck, copy }: DeckVisitProps) {
  const { kind } = copy.ownership;
  const inLibrary = kind === 'own' || kind === 'copied';
  const nothingToSave = deck.cardCount === 0 && !inLibrary;
  return (
    <CoverScreen
      deck={deck}
      owned={kind === 'own'}
      headerAction={<ReviewerCatalogLink />}
      note={
        inLibrary || nothingToSave
          ? 'This deck is too short to try here.'
          : 'This deck is too short to try here. Save a copy to study it.'
      }
      problem={copy.problem}
      action={nothingToSave ? <BrowseReviewers /> : <ShortDeckCopy deck={deck} copy={copy} />}
    >
      <ReportDeck code={deck.code} />
    </CoverScreen>
  );
}

function BrowseReviewers() {
  return (
    <Link to={SETS_PATH} className={coverButton}>
      Browse reviewers
    </Link>
  );
}

/** Holds the button's place until the session is known, so the bar under the card doesn't grow on screen. */
function ShortDeckCopy({ deck, copy }: DeckVisitProps) {
  if (copy.ownership.kind !== 'checking') return <DeckCopyButton deck={deck} copy={copy} className={coverButton} />;
  return (
    <FocusKeepingButton unavailable className={coverButton}>
      Save a copy
    </FocusKeepingButton>
  );
}

function LinkIsOff() {
  const { ref } = useFocusOnMount<HTMLHeadingElement>();
  return (
    <PublicDeckLayout>
      <MessageCard
        as="section"
        icon={Link2Off}
        title="This link is off"
        heading="h1"
        headingRef={ref}
        className="mt-6 lg:mt-16"
        actions={
          <Link to={SETS_PATH} className={secondaryButton}>
            Browse reviewers
          </Link>
        }
      >
        Ask the classmate who sent it to turn it on again. You can also try a Revue reviewer.
      </MessageCard>
    </PublicDeckLayout>
  );
}

function PublicDeckLayout({ code, children }: Readonly<{ code?: string; children: ReactNode }>) {
  return (
    <PageLayout
      top={
        <>
          <HomeLink />
          <ReviewerCatalogLink />
        </>
      }
      fadesIn={false}
    >
      {children}
      {code && <ReportDeck code={code} />}
    </PageLayout>
  );
}

function ReportDeck({ code }: Readonly<{ code: string }>) {
  return (
    <p className="shared-deck-report">
      Something wrong with this deck?{' '}
      <SupportLink subject={`Report a shared deck: ${code}`} className={textLinkTarget}>
        Report it
      </SupportLink>
    </p>
  );
}
