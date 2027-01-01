import './reviewer-preview.css';
import { MoreReviewers } from './MoreReviewers';
import { SaveSetAction } from './SaveSetAction';
import { useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { ArrowRight, Layers2, BookOpen } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { PublicSet, PublicSetPage } from '../application/publicContent';
import {
  canRecheckTrial,
  publicCatalogRetry,
  publicContentKeys,
  trialConflictsWithPreview,
} from '../application/publicContentQueries';
import { usePublicContentQueries } from './PublicContentProvider';
import { ReviewerSubjectIcon } from './ReviewerSubjectIcon';
import { blueAccentButton, secondaryButton } from '../../../shared/ui/buttonStyles';
import { TRIAL_CARD_COUNT } from '../../../shared/product/studyRules';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import { FactLine } from '../../../shared/ui/FactLine';
import { BackButton, HomeLink, ReviewerCatalogLink } from '../../../shared/ui/HeaderLinks';
import { LoadFailed } from '../../../shared/ui/LoadFailed';
import { LoadingPlaceholder } from '../../../shared/ui/LoadingFeedback';
import { MessageScreen } from '../../../shared/ui/MessageScreen';
import { PageLayout } from '../../../shared/ui/PageLayout';
import { ShareLinks } from '../../../shared/ui/ShareLinks';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { useFirstLoadNotice } from '../../../shared/ui/useFirstLoadNotice';
import { useActionFrame } from '../../../shared/ui/useActionFrame';
import { usePageTitle } from '../../../shared/ui/usePageTitle';
import { routeState } from '../../../shared/navigation/routeState';
import { useReviewerShown } from '../../../shared/funnel/useReviewerShown';
import { LIBRARY_PATH, PUBLISHED_PATH, setSharePath, trialPath } from '../../../shared/navigation/paths';

/** One set's preview at /sets/:setKey, the page a classmate's shared link opens. */
export function SetPage({ preloadTrialPage }: Readonly<{ preloadTrialPage: () => Promise<unknown> }>) {
  const { publicSetQuery, reviewerGroupsQuery } = usePublicContentQueries();
  const { setKey = '', shareCode } = useParams();
  const { fromPublished } = routeState(useLocation());
  const queryClient = useQueryClient();
  const previewQuery = publicSetQuery(shareCode ?? setKey, shareCode === undefined ? 'key' : 'share');
  const publicSet = useQuery({
    ...previewQuery,
    // Coming from the set list, the summary is already known, so the page shows it at once.
    placeholderData: () => {
      const sets = fromPublished
        ? queryClient
            .getQueriesData<InfiniteData<PublicSetPage>>({ queryKey: publicContentKeys.topics })
            .flatMap(([, catalog]) => catalog?.pages.flatMap((page) => page.items) ?? [])
        : queryClient.getQueryData(reviewerGroupsQuery.queryKey)?.flatMap((group) => group.reviewers);
      const match = sets?.find((set) =>
        shareCode === undefined ? set.setKey === setKey : set.shareCode === shareCode,
      );
      return match && { value: match, started: 0, finished: 0 };
    },
  });
  usePageTitle(publicSet.data?.value?.title);

  if (publicSet.isLoadingError) {
    return <LoadFailed onRetry={() => void publicSet.refetch()} retrying={publicSet.isFetching} />;
  }
  if (publicSet.data?.value === null) {
    const catalogAction = fromPublished ? (
      <BackButton label="Back" fallbackPath={PUBLISHED_PATH} />
    ) : (
      <ReviewerCatalogLink className={secondaryButton} guestLabel="See all reviewers" />
    );
    if (shareCode !== undefined)
      return (
        <MessageScreen title="This link isn’t working" icon={BookOpen} action={catalogAction}>
          Part of it may be missing. Open it from the message again, or try a reviewer.
        </MessageScreen>
      );
    return (
      <MessageScreen title="This reviewer isn’t available right now" icon={BookOpen} action={catalogAction}>
        Choose another reviewer instead.
      </MessageScreen>
    );
  }
  return (
    // A new page for each reviewer, so after a link in the list below, Tab starts at the top as on any other page.
    <div key={previewQuery.queryKey[1]} className="reviewer-preview">
      <PageLayout top={<SetPreviewNavigation />}>
        {publicSet.isPending ? (
          <WhenSlow>
            <LoadingPlaceholder kind="preview" blue className="mt-3">
              Loading the reviewer…
            </LoadingPlaceholder>
          </WhenSlow>
        ) : (
          <SetDetails
            publicSet={publicSet.data.value}
            previewKey={previewQuery.queryKey[1]}
            previewStarted={publicSet.data.started}
            previewFinished={publicSet.data.finished}
            preloadTrialPage={preloadTrialPage}
          />
        )}
      </PageLayout>
    </div>
  );
}

function SetPreviewNavigation() {
  const { fromLibrary, fromPublished } = routeState(useLocation());
  if (fromPublished) return <BackButton label="Back" fallbackPath={PUBLISHED_PATH} />;
  return (
    <>
      {fromLibrary ? <BackButton label="Library" fallbackPath={LIBRARY_PATH} /> : <HomeLink />}
      <ReviewerCatalogLink />
    </>
  );
}

function SetDetails({
  publicSet,
  previewKey,
  previewStarted,
  previewFinished,
  preloadTrialPage,
}: Readonly<{
  publicSet: PublicSet;
  previewKey: string;
  previewStarted: number;
  previewFinished: number;
  preloadTrialPage: () => Promise<unknown>;
}>) {
  const sampleHeadingId = useId();
  const actionFrame = useRef<HTMLFieldSetElement>(null);
  useActionFrame(actionFrame);
  useReviewerShown(publicSet.setKey);
  const { trialCardsQuery } = usePublicContentQueries();
  const trial = useQuery({
    ...trialCardsQuery(publicSet.setKey),
    enabled: publicSet.trialAvailable,
    ...publicCatalogRetry,
    refetchOnWindowFocus: false,
  });
  const trialRead = trial.data;
  const previewIsNewer = trialRead !== undefined && trialRead.finished < previewStarted;
  const sampleQuestion = publicSet.sampleQuestion;
  const conflictingRead =
    publicSet.trialAvailable &&
    !previewIsNewer &&
    trialRead !== undefined &&
    trialConflictsWithPreview(trialRead, previewFinished, publicSet);
  const laterCards = trialRead?.value?.cards?.slice(1);
  const cachedQuestion = laterCards?.[0]?.question;
  const trialAnswersPreview = laterCards?.some((card) => card.question === sampleQuestion);
  const question =
    previewIsNewer || conflictingRead || trialRead === undefined || trialAnswersPreview
      ? (sampleQuestion ?? cachedQuestion)
      : cachedQuestion;
  const trialAvailable = publicSet.trialAvailable && (previewIsNewer || trialRead?.value !== null);
  useEffect(() => {
    if (trialAvailable) void preloadTrialPage().catch(() => undefined);
  }, [preloadTrialPage, trialAvailable]);
  const showSample = trialAvailable && (trial.isPending || Boolean(question));
  const refetchTrial = trial.refetch;
  const recheckTrial = conflictingRead && trial.fetchStatus === 'idle' && canRecheckTrial(trial.error, previewFinished);
  const checkingTrial = publicSet.trialAvailable && (trial.isPending || trial.isFetching || recheckTrial);
  const waitingForSample = !sampleQuestion && checkingTrial;
  useEffect(() => {
    if (recheckTrial) void refetchTrial({ cancelRefetch: false });
  }, [recheckTrial, refetchTrial]);

  return (
    <>
      <article className="set-detail" data-loading-slot={checkingTrial ? 'trial-availability' : undefined}>
        <header className="set-detail-header">
          <p className="flex items-center gap-2 text-label font-semibold text-saved-set">
            <ReviewerSubjectIcon subject={publicSet.subject} setKey={publicSet.setKey} look="lead" />
            {!publicSet.saveAllowed && 'Practice only'}
          </p>
          <h1 className="public-page-title mt-3 wrap-anywhere">{publicSet.title}</h1>
          <FactLine
            facts={[`Published by ${publicSet.publisherName}`, cardCountLabel(publicSet.cardCount)]}
            className="mt-2 text-label font-medium text-muted-on-page"
          />
          {publicSet.description && (
            <p className="mt-3 max-w-[54ch] text-body text-muted-on-page">{publicSet.description}</p>
          )}
          {!trialAvailable && (
            <p id="trial-unavailable-note" className="mt-4 text-label text-muted-on-page">
              {publicSet.trialAvailable
                ? 'This trial is unavailable right now.'
                : `The trial needs ${TRIAL_CARD_COUNT} cards, and this reviewer has ${cardCountLabel(publicSet.cardCount)} right now.`}
            </p>
          )}
        </header>
        {showSample && (
          <div className="set-detail-sample-frame">
            <div aria-hidden="true" className="set-detail-sample-stack">
              <span className="sample-leaf sample-leaf-blue" />
              <span className="sample-leaf sample-leaf-lavender" />
            </div>
            <section className="set-detail-sample pearl-card pearl-card-sky rounded-card">
              <h2
                id={sampleHeadingId}
                className="set-detail-sample-label flex items-center gap-2 text-label font-semibold text-saved-set"
              >
                <Layers2 aria-hidden="true" className="size-4 shrink-0" />
                Sample question
              </h2>
              {question ? (
                <section
                  aria-labelledby={sampleHeadingId}
                  className="set-detail-question loading-reveal text-section font-bold"
                >
                  <p className="whitespace-pre-wrap wrap-anywhere">{question}</p>
                </section>
              ) : (
                <div data-loading-slot="sample" className="set-detail-question flex min-h-[1lh] items-center">
                  <WhenSlow>
                    <span className="loading-bar" data-loading-indicator aria-hidden="true" />
                    <output className="sr-only">Loading the sample question…</output>
                  </WhenSlow>
                </div>
              )}
            </section>
          </div>
        )}
        <div className={`set-detail-actions ${waitingForSample ? 'invisible' : ''}`} inert={waitingForSample}>
          <ShareLinks
            key={publicSet.shareCode}
            title={publicSet.title}
            path={`${setSharePath(publicSet.shareCode)}?from=share`}
          />
        </div>
        <fieldset ref={actionFrame} className="set-detail-study">
          <legend className="sr-only">Reviewer actions</legend>
          {publicSet.saveAllowed && (
            <SaveSetAction key={publicSet.setKey} shareCode={publicSet.shareCode} setKey={publicSet.setKey} />
          )}
          <TrialAction
            setKey={publicSet.setKey}
            available={trialAvailable}
            previewKey={previewKey}
            preloadTrialPage={preloadTrialPage}
          />
        </fieldset>
      </article>
      <MoreReviewers publicSet={publicSet} ready={!checkingTrial} />
    </>
  );
}

function TrialAction({
  setKey,
  available,
  previewKey,
  preloadTrialPage,
}: Readonly<{
  setKey: string;
  available: boolean;
  previewKey: string;
  preloadTrialPage: () => Promise<unknown>;
}>) {
  const location = useLocation();
  const navigate = useNavigate();
  const { fromPublished } = routeState(location);
  const [openingFrom, setOpeningFrom] = useState<string | null>(null);
  const opening = useRef<symbol>(undefined);
  const showOpening = useFirstLoadNotice(available && openingFrom === location.key);
  const className = `${blueAccentButton} w-full`;
  const label = `Try ${TRIAL_CARD_COUNT} cards`;
  const to = trialPath(setKey);
  const state = { fromPublished, trialPreviewKey: previewKey };

  useLayoutEffect(() => {
    return () => {
      opening.current = undefined;
    };
  }, [location.key]);

  function startOpening(event: MouseEvent<HTMLAnchorElement>) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey
    )
      return;
    event.preventDefault();
    if (opening.current) return;
    const requestedOpening = Symbol();
    opening.current = requestedOpening;
    setOpeningFrom(location.key);
    void preloadTrialPage()
      .catch(() => undefined)
      .then(() => {
        if (opening.current === requestedOpening) void navigate(to, { state });
      });
  }

  if (!available) {
    return (
      <button type="button" disabled className={className} aria-describedby="trial-unavailable-note">
        {label}
      </button>
    );
  }
  return (
    <Link to={to} state={state} className={className} onClick={startOpening}>
      <span aria-live="polite">{showOpening ? 'Opening trial…' : label}</span>
      <ArrowRight aria-hidden="true" size={20} className="shrink-0" />
    </Link>
  );
}
