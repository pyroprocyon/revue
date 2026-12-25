import type { ReactNode } from 'react';
import { countText } from '../../../shared/ui/cardCount';
import type { Aces, Joker } from '../application/aces';
import { JokerFace } from './AceCharacters';
import { dayNoun, jokerStoryText, longestMemoryText, shortQuestion } from './acePresentation';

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
          title="Your longest memory"
          question={longestMemory.question}
          story={longestMemoryText(longestMemory)}
          picture={<DayCount days={longestMemory.days} />}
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
      picture={!faceIsOnTheShelf && <JokerFace />}
    />
  );
}

/** The story beside it says the same in words. */
function DayCount({ days }: Readonly<{ days: number }>) {
  return (
    <span aria-hidden="true" className="ace-record-days" data-long={days >= 1000 || undefined}>
      <b>{countText(days)}</b>
      <span>{dayNoun(days)}</span>
    </span>
  );
}

const LONGEST_LARGE_QUESTION = 64;

function RecordCard({
  title,
  question,
  story,
  picture,
}: Readonly<{ title: string; question: string; story: string; picture: ReactNode }>) {
  const shownQuestion = shortQuestion(question);
  return (
    <div className="ace-record rounded-card pearl-card">
      <div className="ace-record-text">
        <h3 className="text-label font-semibold text-accent">{title}</h3>
        <p className="ace-record-question" data-long={shownQuestion.length > LONGEST_LARGE_QUESTION || undefined}>
          {shownQuestion}
        </p>
        <p className="ace-record-story">{story}</p>
      </div>
      {picture && <span className="ace-record-card">{picture}</span>}
    </div>
  );
}
