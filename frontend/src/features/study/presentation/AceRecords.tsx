import type { ReactNode } from 'react';
import { cardNoun, countText } from '../../../shared/ui/cardCount';
import type { Aces, Joker, LongestMemory } from '../application/aces';
import { JokerFace } from './AceCharacters';
import { dayNoun, jokerStory, shortQuestion } from './acePresentation';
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
      {longestMemory && <MemoryRecord memory={longestMemory} />}
    </section>
  );
}

/** Jinx has one place for every student, so he is never on the shelf. */
export function JokerRecord({ aces, joker }: Readonly<{ aces: Aces; joker: Joker }>) {
  const { cardsMissed = 0, jokersCaught } = aces;
  const { missed, caught, gap } = jokerStory(joker, aces);
  const wonBack = (
    <>
      <b>{countText(jokersCaught)}</b> of {countText(cardsMissed)} missed {cardNoun(cardsMissed)} won back
    </>
  );
  return (
    <RecordPanel
      character="jinx"
      picture={<JokerFace />}
      name="How you bounce back"
      count={cardsMissed > 0 && wonBack}
      bar={cardsMissed > 0 && <WonBackBar share={jokersCaught / cardsMissed} />}
    >
      <h4 className="panel-name">Your best comeback</h4>
      <Question>{joker.question}</Question>
      <p className="ace-record-story">
        {missed} <span>{caught}</span> {gap}
      </p>
    </RecordPanel>
  );
}

function MemoryRecord({ memory: { question, days } }: Readonly<{ memory: LongestMemory }>) {
  const kept = (
    <>
      <b>
        {countText(days)} <span>{dayNoun(days)}</span>
      </b>{' '}
      and still by heart
    </>
  );
  return (
    <RecordPanel character="remi" picture={<RemiFace />} name="Your longest memory" count={kept}>
      <h4 className="panel-name">Remi kept this one longest</h4>
      <Question>{question}</Question>
      <p className="ace-record-story">{ELEPHANT_TRIVIA}</p>
    </RecordPanel>
  );
}

function WonBackBar({ share }: Readonly<{ share: number }>) {
  return (
    <span aria-hidden="true" className="won-back-bar">
      <span style={{ width: `${100 * share}%` }} />
    </span>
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

type RecordPanelProps = Readonly<{
  character: 'jinx' | 'remi';
  picture: ReactNode;
  name: string;
  count: ReactNode;
  bar?: ReactNode;
  children: ReactNode;
}>;

function RecordPanel({ character, picture, name, count, bar, children }: RecordPanelProps) {
  return (
    <div className="ace-record night-panel" data-character={character}>
      <div className="ace-record-top">
        <div>
          <h3 className="panel-name">{name}</h3>
          {count && <p className="ace-record-count">{count}</p>}
          {bar}
        </div>
        <span className="ace-record-picture">{picture}</span>
      </div>
      <div className="ace-record-low">{children}</div>
    </div>
  );
}
