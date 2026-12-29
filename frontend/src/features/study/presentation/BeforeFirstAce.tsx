import { Link } from 'react-router';
import { TODAY_PATH } from '../../../shared/navigation/paths';
import { indigoGlassButton } from '../../../shared/ui/buttonStyles';
import type { Aces } from '../application/aces';
import { cardsStartedText, daysStudiedText, NO_BREAK_SPACE } from './acePresentation';
import { JokerRecord } from './AceRecords';
import { CardBack } from './CardBack';
import { HowItWorksTextLink } from './HowItWorksTextLink';
import { ShelfSky } from './ShelfSky';
import { YourClimb } from './YourClimb';

export function BeforeFirstAce({ aces }: Readonly<{ aces: Aces }>) {
  const { bestJoker, climb, cardsStarted, daysStudied, firstAceExpected } = aces;
  const hasStarted = cardsStarted > 0;
  // Your climb counts them too.
  const showsCards = hasStarted && !climb?.length;
  return (
    <>
      <div aria-hidden="true" className="ace-shelf" data-none-started={!hasStarted || undefined}>
        <ShelfSky />
        <div className="ace-hand first-ace-hand">
          <span className="first-ace-card first-ace-back face-down-card">
            <CardBack />
          </span>
        </div>
        <div className="ace-plank" data-bare />
      </div>
      {(hasStarted || daysStudied > 0) && (
        <div className="aces-facts">
          {showsCards && <p>{cardsStartedText(cardsStarted)}</p>}
          <p>{daysStudiedText(daysStudied)}</p>
        </div>
      )}
      <YourClimb aces={aces} />
      <div className="aces-panels" data-pair={bestJoker !== null || undefined}>
        {bestJoker && <JokerRecord aces={aces} joker={bestJoker} />}
        <div className="aces-rule night-panel">
          <h3>Your first Ace is still face down</h3>
          <p>
            {`It turns over when Revue can wait 30${NO_BREAK_SPACE}days or more to ask a card again.`}
            {hasStarted && firstAceExpected && ' The first usually comes within a month.'}
          </p>
          <HowItWorksTextLink />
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
