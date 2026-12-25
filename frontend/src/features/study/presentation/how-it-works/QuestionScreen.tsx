import '../deck-metals.css';
import { Orbit } from 'lucide-react';
import type { ReactNode } from 'react';
import { HeartMark } from '../RevueHeart';
import { StoryCalendar } from './StoryCalendar';
import { QuietStoryButton, StoryButton, StoryWords } from './StoryParts';
import type { StoryScreen, StoryScreenProps } from './storyScreens';

export type QuestionScreenName = Exclude<
  StoryScreen,
  'opening' | 'faceDown' | 'firstAce' | 'collection' | 'royals' | 'ending'
>;

const QUESTION = 'Why do we have leap years?';
const ANSWER =
  'The Earth takes about 365¼ days to go around the Sun. Every four years, the quarters add up to one extra day.';

const WORDS: Record<QuestionScreenName, Readonly<{ title: string; text: string }>> = {
  question: { title: 'Try this one.', text: 'Say the answer in your head. Then check.' },
  answer: { title: 'Did you know it?', text: 'Be honest. Your answer decides when you see it again.' },
  nextDay: { title: 'Next day. Know it now?', text: 'Miss one, and Revue asks again soon.' },
  dayFour: { title: '4 days later. Still know it?', text: 'Each time you do, Revue waits longer to ask again.' },
  daySeventeen: {
    title: '2 weeks later. Still know it?',
    text: 'It’s a Keeper now. Know it again, and it becomes an Ace.',
  },
};

const CALENDAR_DAYS: Partial<Record<QuestionScreenName, Readonly<{ from: number; to: number }>>> = {
  nextDay: { from: 0, to: 1 },
  dayFour: { from: 0, to: 4 },
  daySeventeen: { from: 4, to: 17 },
};

const NEXT_TIME = {
  nextDay: 'dayFour',
  dayFour: 'daySeventeen',
  daySeventeen: 'faceDown',
} as const;

export function QuestionScreen({ screen, from, go }: StoryScreenProps & Readonly<{ screen: QuestionScreenName }>) {
  return (
    <>
      <div className="story-stage">
        <QuestionCard screen={screen} from={from} turnOver={screen === 'question' ? () => go('answer') : undefined} />
      </div>
      <div className="story-say">
        <StoryWords {...WORDS[screen]} />
      </div>
      <div className="story-actions">
        <QuestionActions screen={screen} go={go} />
      </div>
    </>
  );
}

function QuestionActions({ screen, go }: StoryScreenProps & Readonly<{ screen: QuestionScreenName }>) {
  if (screen === 'question') return <StoryButton onClick={() => go('answer')}>Show answer</StoryButton>;
  if (screen === 'answer')
    return (
      <>
        <QuietStoryButton onClick={() => go('nextDay')}>Not yet</QuietStoryButton>
        <StoryButton onClick={() => go('dayFour')}>I knew it</StoryButton>
      </>
    );
  return (
    <StoryButton onClick={() => go(NEXT_TIME[screen])}>
      {screen === 'nextDay' ? 'I know it now' : 'I still know it'}
    </StoryButton>
  );
}

type QuestionCardProps = Readonly<{ screen: QuestionScreenName; from?: StoryScreen; turnOver?: () => void }>;

function QuestionCard({ screen, from, turnOver }: QuestionCardProps) {
  const showsAnswer = screen === 'answer';
  const turned = showsAnswer ? from !== undefined && from !== 'ending' : from === 'answer' && screen !== 'question';
  const days = CALENDAR_DAYS[screen];
  return (
    <div className="story-question" data-turned={turned || undefined}>
      {turned && (
        <QuestionFace turnsAway>
          <CardText answer={!showsAnswer} />
        </QuestionFace>
      )}
      <QuestionFace>
        <CardText answer={showsAnswer} />
      </QuestionFace>
      {turnOver && (
        <button type="button" tabIndex={-1} aria-hidden="true" className="story-question-tap" onClick={turnOver} />
      )}
      {days && <StoryCalendar from={from === 'nextDay' ? 1 : days.from} to={days.to} />}
      {screen === 'daySeventeen' && <KeeperBadge />}
    </div>
  );
}

/** Revue waited more than a week to ask, so the question is a Keeper before it becomes an Ace. Keepers are metal in the app. */
function KeeperBadge() {
  return (
    <span aria-hidden="true" className="story-keeper" data-metal="gold">
      <HeartMark className="story-keeper-mark" />
      <b>1</b>
      <span>Keeper</span>
    </span>
  );
}

function QuestionFace({ turnsAway = false, children }: Readonly<{ turnsAway?: boolean; children: ReactNode }>) {
  return (
    <div
      className="story-question-face rounded-control"
      data-turns-away={turnsAway || undefined}
      aria-hidden={turnsAway}
    >
      <span className="story-subject status-label">
        <Orbit aria-hidden="true" size={16} className="shrink-0" />
        Astronomy
      </span>
      {children}
    </div>
  );
}

function CardText({ answer }: Readonly<{ answer: boolean }>) {
  return <p data-answer={answer || undefined}>{answer ? ANSWER : QUESTION}</p>;
}
