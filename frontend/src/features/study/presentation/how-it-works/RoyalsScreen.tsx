import { RoyalCard } from '../RoyalCard';
import { StoryButton, StoryWords, variables } from './StoryParts';
import type { StoryScreenProps } from './storyScreens';

/**
 * The median days of a simulated learner with 10 new cards a day who studies 4 days in 5 and keeps every deck
 * (December 26, 2026).
 */
const PACES = [
  { name: '100 Aces', wait: '6 weeks', days: 39 },
  { name: 'The Queen', wait: '18 months', days: 533 },
  { name: 'The King', wait: '22 months', days: 657 },
] as const;
const LONGEST = PACES[2].days;

export function RoyalsScreen({ go }: StoryScreenProps) {
  return (
    <>
      <div className="story-stage">
        <span className="story-glow" data-glow="deep-indigo" data-shown />
        <div className="story-royals">
          <div aria-hidden="true" className="story-royal-pair">
            <div className="story-card">
              <RoyalCard who="queen" hasCome={false} />
            </div>
            <div className="story-card">
              <RoyalCard who="king" hasCome={false} />
            </div>
          </div>
          <dl className="story-paces">
            {PACES.map(({ name, wait, days }, index) => (
              <div key={name} style={variables({ '--share': `${(100 * days) / LONGEST}%`, '--order': index })}>
                <dt>{name}</dt>
                <dd>{wait}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <div className="story-say">
        <StoryWords
          title="Think you can get both?"
          text={'Your 4,000th Ace brings out\u00a0the\u00a0Queen. Your 5,000th, the King himself.'}
          note={'At 10 new flashcards a day, 4\u00a0days\u00a0out\u00a0of\u00a05. Study more, wait less.'}
        />
      </div>
      <div className="story-actions">
        <StoryButton onClick={() => go('ending')}>Meet three more</StoryButton>
      </div>
    </>
  );
}
