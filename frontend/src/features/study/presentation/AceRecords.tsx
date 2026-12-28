import type { ReactNode } from 'react';
import { countText } from '../../../shared/ui/cardCount';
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
      className="ace-records"
      data-pair={Boolean(bestJoker && longestMemory) || undefined}
    >
      {bestJoker && <JokerRecord aces={aces} joker={bestJoker} />}
      {longestMemory && (
        <RecordCard
          title="Remi kept this one longest"
          question={longestMemory.question}
          story={longestMemoryText(longestMemory)}
          trivia={ELEPHANT_TRIVIA}
          character="remi"
          picture={<RemiFace />}
        />
      )}
    </section>
  );
}

export function JokerRecord({
  aces,
  joker,
  faceIsOnTheShelf = false,
}: Readonly<{ aces: Aces; joker: Joker; faceIsOnTheShelf?: boolean }>) {
  const { jokersCaught } = aces;
  return (
    <RecordCard
      title={jokersCaught === 1 ? 'Your first Joker caught' : `One of ${countText(jokersCaught)} Jokers caught`}
      question={joker.question}
      story={jokerStoryText(joker, aces)}
      character="jinx"
      picture={!faceIsOnTheShelf && <JokerFace />}
    />
  );
}

const LONGEST_LARGE_QUESTION = 64;

function RecordCard({
  title,
  question,
  story,
  trivia,
  character,
  picture,
}: Readonly<{
  title: string;
  question: string;
  story: string;
  trivia?: string;
  character: 'jinx' | 'remi';
  picture: ReactNode;
}>) {
  const shownQuestion = shortQuestion(question);
  return (
    <div className="ace-record rounded-card pearl-card">
      <div className="ace-record-text">
        <h3 className="text-label font-semibold text-accent">{title}</h3>
        <p className="ace-record-question" data-long={shownQuestion.length > LONGEST_LARGE_QUESTION || undefined}>
          {shownQuestion}
        </p>
        <p className="ace-record-story">{story}</p>
        {trivia && <p className="ace-record-trivia">{trivia}</p>}
      </div>
      {picture && (
        <span className="ace-record-card" data-character={character}>
          {picture}
        </span>
      )}
    </div>
  );
}
