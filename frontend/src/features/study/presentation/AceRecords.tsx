import type { ReactNode } from 'react';
import { cardNoun, countText } from '../../../shared/ui/cardCount';
import type { Aces, Joker } from '../application/aces';
import { JokerFace } from './AceCharacters';
import { jokerStoryText, longestMemoryText, shortQuestion } from './acePresentation';
import { RemiFace } from './RemiFace';

/** Four zoo elephants reacted to the scent of relatives, one pair after 12 years apart (doi.org/10.3390/ani13040679). */
const ELEPHANT_TRIVIA = 'Elephants can go 12 years. Beat that!';

/** One card the learner turned around, and the card they still knew after their longest gap. */
export function AceRecords({ aces }: Readonly<{ aces: Aces }>) {
  const { bestJoker, longestMemory } = aces;
  if (!bestJoker && !longestMemory) return null;
  return (
    <section
      aria-label="Your records"
      className="aces-panels"
      data-pair={Boolean(bestJoker && longestMemory) || undefined}
    >
      {bestJoker && <JokerRecord aces={aces} joker={bestJoker} />}
      {longestMemory && (
        <RecordPanel character="remi" picture={<RemiFace />}>
          <h3 className="panel-name">Remi kept this one longest</h3>
          <Question>{longestMemory.question}</Question>
          <p className="ace-record-story">{longestMemoryText(longestMemory)}</p>
          <p className="ace-record-trivia">{ELEPHANT_TRIVIA}</p>
        </RecordPanel>
      )}
    </section>
  );
}

/** Jinx has one place for every student, so he is never on the shelf. */
export function JokerRecord({ aces, joker }: Readonly<{ aces: Aces; joker: Joker }>) {
  const { cardsMissed = 0, jokersCaught } = aces;
  return (
    <RecordPanel character="jinx" picture={<JokerFace />}>
      <h3 className="panel-name">How you bounce back</h3>
      {cardsMissed > 0 && <WonBack caught={jokersCaught} missed={cardsMissed} />}
      <h4 className="panel-name">Your best comeback</h4>
      <Question>{joker.question}</Question>
      <p className="ace-record-story">{jokerStoryText(joker, aces)}</p>
    </RecordPanel>
  );
}

function WonBack({ caught, missed }: Readonly<{ caught: number; missed: number }>) {
  return (
    <>
      <p className="won-back">
        <b>{countText(caught)}</b> of {countText(missed)} missed {cardNoun(missed)} won back
      </p>
      <span aria-hidden="true" className="won-back-bar">
        <span style={{ width: `${(100 * caught) / missed}%` }} />
      </span>
    </>
  );
}

const LONGEST_LARGE_QUESTION = 64;

function Question({ children }: Readonly<{ children: string }>) {
  const question = shortQuestion(children);
  return (
    <p className="ace-record-question" data-long={question.length > LONGEST_LARGE_QUESTION || undefined}>
      {question}
    </p>
  );
}

function RecordPanel({
  character,
  picture,
  children,
}: Readonly<{ character: 'jinx' | 'remi'; picture: ReactNode; children: ReactNode }>) {
  return (
    <div className="ace-record night-panel" data-character={character}>
      <span className="ace-record-card" data-character={character}>
        {picture}
      </span>
      {children}
    </div>
  );
}
