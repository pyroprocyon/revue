import './ace-finishes.css';
import './aces.css';
import './royal-card.css';
import './moon-and-sun.css';
import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { ACES_PATH } from '../../../shared/navigation/paths';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { countText } from '../../../shared/ui/cardCount';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { LoadProblemCard } from '../../../shared/ui/LoadProblemCard';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { isFirstAceNew, type Aces } from '../application/aces';
import { cardsStartedText, daysStudiedText, restingText } from './acePresentation';
import { AceRecords } from './AceRecords';
import { AceShelf } from './AceShelf';
import { BeforeFirstAce } from './BeforeFirstAce';
import { sessionExpired, useAces } from './ReviewProvider';
import { YourClimb } from './YourClimb';

const ACES_BEFORE_THE_QUEEN_JOINS = 10;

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
        <LoadProblemCard title="Your wins couldn’t load" onRetry={retry} retrying={isFetching} />
      </div>
    );
  }
  return (
    <WhenSlow>
      <LoadingStatus>Loading your wins…</LoadingStatus>
    </WhenSlow>
  );
}

function AcesContent({ aces, takesFocus }: Readonly<{ aces: Aces; takesFocus: boolean }>) {
  const content = useRef<HTMLDivElement>(null);
  const requestFocus = useContext(FocusRequestContext);
  useLayoutEffect(() => {
    if (takesFocus && document.activeElement === document.body) requestFocus(content.current);
  }, [takesFocus, requestFocus]);
  const isNew = aces.count < ACES_BEFORE_THE_QUEEN_JOINS;
  return (
    <div ref={content} tabIndex={-1} className="aces outline-none" data-new={isNew || undefined}>
      <h2 className="sr-only">Your wins</h2>
      {aces.milestones.length === 0 ? <BeforeFirstAce aces={aces} /> : <Milestones aces={aces} isNew={isNew} />}
    </div>
  );
}

function Milestones({ aces, isNew }: Readonly<{ aces: Aces; isNew: boolean }>) {
  const { cardsStarted, daysStudied, milestones, resting } = aces;
  const isFirstAce = isFirstAceNew(aces);
  return (
    <>
      {/* A new milestone starts the shelf again, with that card in front. */}
      <AceShelf key={milestones.length} aces={aces} nameplate={nameplateText(aces)} withQueen={!isNew} />
      {isFirstAce && <p className="first-ace-words">Your first Ace!</p>}
      <div className="aces-facts">
        {isFirstAce && <p className="aces-resting">It can rest for a month or more.</p>}
        <p>{daysStudiedText(daysStudied)}</p>
        <p>{cardsStartedText(cardsStarted)}</p>
        {!isFirstAce && (
          <p className="aces-resting">
            An Ace can rest for a month or more. {resting > 0 && <span>{restingText(resting)}</span>}
          </p>
        )}
      </div>
      <YourClimb aces={aces} />
      <AceRecords aces={aces} />
    </>
  );
}

/** The words on the shelf. A lone card already says its number, so its shelf stays bare. */
function nameplateText({ count }: Aces) {
  return count === 1 ? null : `${countText(count)} and counting`;
}
