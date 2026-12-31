import './study-page.css';
import './shared-deck.css';
import { useQuery } from '@tanstack/react-query';
import { Check, Link2, Link2Off, Share2 } from 'lucide-react';
import { useEffect, useId, useState, type ComponentProps, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { PublicContentReader } from '../../catalog/application/publicContent';
import { publicCatalogRetry, publicContentKeys } from '../../catalog/application/publicContentQueries';
import type { SharedDeck } from '../../catalog/application/sharedDeck';
import { countTrialFinish, countTrialStart, NO_REVIEWER, noteSharedDeckShown } from '../../../shared/funnel/stepCounts';
import { deckPath, setSharePath, SETS_PATH } from '../../../shared/navigation/paths';
import { usePublicSession } from '../../../shared/navigation/publicSession';
import { routeState, TRYING_DECK } from '../../../shared/navigation/routeState';
import {
  indigoGlassButton,
  indigoGlassOutlineButton,
  secondaryButton,
  textLinkTarget,
} from '../../../shared/ui/buttonStyles';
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
import { rateTrial, startTrial, trialSummary } from '../domain/trialSession';
import { coverButton, DeckCover, TryButton } from './DeckCover';
import { TrialResultHeading, TrialResultPanel } from './TrialResult';
import { TrialScreen } from './TrialScreen';
import { RATINGS, RecallMeter, type Rating } from './ratings';

type SharedDeckReader = Pick<PublicContentReader, 'sharedDeck' | 'ownDeckId'>;

/** A classmate's deck at /s/:shareCode. It opens on the deck's cover, then five cards to try, and nothing is saved. */
export function SharedDeckPage({ reader }: Readonly<{ reader: SharedDeckReader }>) {
  const { shareCode = '' } = useParams();
  return (
    <div key={shareCode} className="shared-deck">
      <SharedDeckEntry code={shareCode} reader={reader} />
    </div>
  );
}

function SharedDeckEntry({ code, reader }: Readonly<{ code: string; reader: SharedDeckReader }>) {
  const session = usePublicSession();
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
  const ownDeck = useQuery({
    queryKey: [...publicContentKeys.sharedDeck(code), 'own'],
    queryFn: () => reader.ownDeckId(code),
    enabled: session === 'signed-in',
    retry: false,
  });
  usePageTitle(deck.data?.title);
  const shown = Boolean(deck.data);
  useEffect(() => {
    if (shown) noteSharedDeckShown(pathname);
  }, [shown, pathname]);

  if (deck.isPending) return <LoadingScreen trial text="Loading the deck…" />;
  if (deck.isError) return <LoadFailed onRetry={() => void deck.refetch()} retrying={deck.isFetching} />;
  if (deck.data === null) return <LinkIsOff />;
  const ownDeckId = session === 'signed-in' ? (ownDeck.data ?? null) : null;
  if (deck.data.cards.length === 0) return <ShortDeck deck={deck.data} ownDeckId={ownDeckId} />;
  if (tryingDeck) return <DeckTrial deck={deck.data} ownDeckId={ownDeckId} />;
  return (
    <CoverScreen
      deck={deck.data}
      owned={ownDeckId !== null}
      headerAction={<HeaderAction ownDeckId={ownDeckId} />}
      note={ownDeckId === null ? 'No account needed' : 'Your classmates see this first'}
      action={
        <TryButton
          cardCount={deck.data.cards.length}
          takesFocus={tried}
          onTry={() => {
            setTried(true);
            void navigate(pathname, { state: TRYING_DECK });
          }}
        />
      }
    />
  );
}

type SharedDeckProps = Readonly<{ deck: SharedDeck; ownDeckId: string | null }>;

function DeckTrial({ deck, ownDeckId }: SharedDeckProps) {
  const { cards } = deck;
  const [trial, setTrial] = useState(() => startTrial(cards.length));
  const { ratings } = trial;
  const index = ratings.length;
  if (index === cards.length) return <DeckTrialFinished deck={deck} ownDeckId={ownDeckId} ratings={ratings} />;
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
    />
  );
}

function HeaderAction({ ownDeckId }: Readonly<{ ownDeckId: string | null }>) {
  if (ownDeckId === null) return <ReviewerCatalogLink />;
  return (
    <Link to={deckPath(ownDeckId)} className={`${indigoGlassOutlineButton} ml-auto shrink-0`}>
      Open deck
    </Link>
  );
}

function DeckTrialFinished({ deck, ownDeckId, ratings }: SharedDeckProps & Readonly<{ ratings: readonly Rating[] }>) {
  const groups = trialSummary(deck.cards, ratings);
  return (
    <PublicDeckLayout ownDeckId={null} code={deck.code}>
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
        <NextStep ownDeckId={ownDeckId} />
      </TrialResultPanel>
    </PublicDeckLayout>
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

function NextStep({ ownDeckId }: Readonly<{ ownDeckId: string | null }>) {
  const owned = ownDeckId !== null;
  return (
    <section className="grid gap-3 border-t border-line px-compact-gutter py-4 sm:grid-cols-[minmax(0,1fr)_fit-content(18rem)] sm:items-center sm:gap-6 sm:px-6 sm:py-5">
      <div className="min-w-0">
        <h2 className="text-section font-bold tracking-tight">{owned ? 'This is your deck' : 'Try another five'}</h2>
        <p className="mt-1 text-body text-pretty text-muted">
          {owned
            ? 'Your classmates see these five cards first.'
            : 'Pick a Revue reviewer on another subject. No account needed.'}
        </p>
      </div>
      <Link to={owned ? deckPath(ownDeckId) : SETS_PATH} className={indigoGlassButton}>
        {owned ? 'Open deck' : 'Browse reviewers'}
      </Link>
    </section>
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
      <DeckCover deck={deck} owned={owned} note={note} action={action} />
      {children}
    </StudyLayout>
  );
}

function ShortDeck({ deck, ownDeckId }: SharedDeckProps) {
  const owned = ownDeckId !== null;
  return (
    <CoverScreen
      deck={deck}
      owned={owned}
      headerAction={<ReviewerCatalogLink />}
      note="This deck is too short to try here."
      action={
        <Link to={owned ? deckPath(ownDeckId) : SETS_PATH} className={coverButton}>
          {owned ? 'Open deck' : 'Browse reviewers'}
        </Link>
      }
    >
      <ReportDeck code={deck.code} />
    </CoverScreen>
  );
}

function LinkIsOff() {
  const { ref } = useFocusOnMount<HTMLHeadingElement>();
  return (
    <PublicDeckLayout ownDeckId={null}>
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

function PublicDeckLayout({
  ownDeckId,
  code,
  children,
}: Readonly<{ ownDeckId: string | null; code?: string; children: ReactNode }>) {
  return (
    <PageLayout
      top={
        <>
          <HomeLink />
          <HeaderAction ownDeckId={ownDeckId} />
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
