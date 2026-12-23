import './ace-finishes.css';
import './aces.css';
import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { ACES_PATH } from '../../../shared/navigation/paths';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { cardNoun, countText } from '../../../shared/ui/cardCount';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { LoadProblemCard } from '../../../shared/ui/LoadProblemCard';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import type { Aces } from '../application/aces';
import { AceRecords } from './AceRecords';
import { AceShelf } from './AceShelf';
import { sessionExpired, useAces } from './ReviewProvider';

const ACES_BEFORE_THE_RULE_IS_FAMILIAR = 10;

export function AcesPage() {
  const { data: aces, error, isError, isFetching, refetch } = useAces();
  const [retried, setRetried] = useState(false);
  const problem = useRef<HTMLDivElement>(null);
  const requestFocus = useContext(FocusRequestContext);
  // The button is disabled during the retry, and a browser then moves its focus to the page.
  useLayoutEffect(() => {
    if (retried && isError && !isFetching && document.activeElement === document.body)
      requestFocus(problem.current?.querySelector('button') ?? null);
  }, [retried, isError, isFetching, requestFocus]);
  if (sessionExpired(error)) return <SessionExpiredRedirect returnTo={ACES_PATH} />;
  if (aces) return <AcesContent aces={aces} takesFocus={retried} />;
  if (isError || (retried && isFetching)) {
    const retry = () => {
      setRetried(true);
      void refetch();
    };
    return (
      <div ref={problem}>
        <LoadProblemCard title="Your Aces couldn’t load" onRetry={retry} retrying={isFetching} />
      </div>
    );
  }
  return (
    <WhenSlow>
      <LoadingStatus>Loading your Aces…</LoadingStatus>
    </WhenSlow>
  );
}

function AcesContent({ aces, takesFocus }: Readonly<{ aces: Aces; takesFocus: boolean }>) {
  const content = useRef<HTMLDivElement>(null);
  const requestFocus = useContext(FocusRequestContext);
  useLayoutEffect(() => {
    if (takesFocus && document.activeElement === document.body) requestFocus(content.current);
  }, [takesFocus, requestFocus]);
  const { count, cardsStarted, daysStudied, milestones } = aces;
  const newest = milestones.at(-1);
  const deletedSome = newest !== undefined && count < newest.aces;
  const mostAces = Math.max(count, newest?.aces ?? 0);
  const isNew = mostAces < ACES_BEFORE_THE_RULE_IS_FAMILIAR;
  const started = `${countText(cardsStarted)} ${cardNoun(cardsStarted)} started`;
  const studied = daysStudiedText(daysStudied);
  const nameplate = nameplateText(aces, started);
  return (
    <div ref={content} tabIndex={-1} className="aces loading-reveal outline-none" data-new={isNew || undefined}>
      <h2 className="sr-only">Your Aces</h2>
      {/* A new milestone starts the shelf again, with that card in front. */}
      <AceShelf key={milestones.length} aces={aces} nameplate={nameplate} />
      {newest && (
        <div className="aces-facts">
          <p>{studied}</p>
          {nameplate !== started && <p>{started}</p>}
          {deletedSome && <p className="aces-note">Your milestones stay when you delete cards.</p>}
        </div>
      )}
      {isNew && (
        <div className="aces-rule rounded-card pearl-card">
          {!newest && <BeforeTheFirstAce aces={aces} started={started} studied={studied} />}
          <p>A card becomes an Ace when Revue can wait a month or more before asking again.</p>
        </div>
      )}
      <AceRecords aces={aces} />
    </div>
  );
}

function daysStudiedText(days: number) {
  return `${countText(days)} ${days === 1 ? 'day' : 'days'} studied`;
}

/** The words on the shelf. A lone card already says its number, so its shelf stays bare. */
function nameplateText({ count, milestones }: Aces, started: string) {
  if (milestones.length === 0 || (milestones.length === 1 && count <= 1)) return null;
  return count === 0 ? started : `${countText(count)} and counting`;
}

function BeforeTheFirstAce({
  aces: { cardsStarted, firstAceExpected },
  started,
  studied,
}: Readonly<{ aces: Aces; started: string; studied: string }>) {
  return (
    <>
      <b>{cardsStarted === 0 ? 'No cards started yet' : started}</b>
      <p>
        {cardsStarted === 0 ? 'Review your first cards.' : `${studied}. Keep reviewing.`}
        {firstAceExpected && ' Your first Ace usually comes within a month.'}
      </p>
    </>
  );
}
