import { Link } from 'react-router';
import { TODAY_PATH } from '../../../shared/navigation/paths';
import { indigoGlassButton } from '../../../shared/ui/buttonStyles';
import type { Aces } from '../application/aces';
import { JokerFace } from './AceCharacters';
import { cardsStartedText, daysStudiedText, NO_BREAK_SPACE } from './acePresentation';
import { JokerRecord } from './AceRecords';
import { CardBack } from './CardBack';
import { HowItWorksTextLink } from './HowItWorksTextLink';

export function BeforeFirstAce({ aces }: Readonly<{ aces: Aces }>) {
  const { bestJoker, cardsStarted, daysStudied, firstAceExpected } = aces;
  const hasStarted = cardsStarted > 0;
  return (
    <>
      <div
        aria-hidden="true"
        className="ace-shelf"
        data-joker={bestJoker !== null || undefined}
        data-none-started={!hasStarted || undefined}
      >
        <div className="ace-hand first-ace-hand">
          {bestJoker && (
            <span className="first-ace-card first-ace-joker" data-character="jinx">
              <JokerFace />
            </span>
          )}
          <span className="first-ace-card first-ace-back face-down-card">
            <CardBack />
          </span>
        </div>
        <div className="ace-plank" data-bare />
      </div>
      {(hasStarted || daysStudied > 0) && (
        <div className="aces-facts">
          {hasStarted && <p>{cardsStartedText(cardsStarted)}</p>}
          <p>{daysStudiedText(daysStudied)}</p>
        </div>
      )}
      <div className="aces-words" data-joker={bestJoker !== null || undefined}>
        {bestJoker && <JokerRecord aces={aces} joker={bestJoker} faceIsOnTheShelf />}
        <div className="aces-rule rounded-card pearl-card">
          <h3>Your first Ace is still face down</h3>
          <p>
            {`It turns over when Revue can wait 30${NO_BREAK_SPACE}days or more to ask a card again.`}
            {hasStarted && firstAceExpected && ' The first usually comes within a month.'} <HowItWorksTextLink />
          </p>
          {!hasStarted && (
            <Link to={TODAY_PATH} className={indigoGlassButton}>
              Go to Today
            </Link>
          )}
        </div>
      </div>
    </>
  );
}
