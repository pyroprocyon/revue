import type { StoryScreen } from './storyScreens';

const WAITS: readonly Readonly<{ wait: string; earns?: string }>[] = [
  { wait: '4 days' },
  { wait: '2 weeks:', earns: 'Keeper' },
  { wait: 'Over a month:', earns: 'Ace' },
];

/** How many of the waits the question has earned. */
const WAITS_EARNED: Partial<Record<StoryScreen, number>> = {
  dayFour: 1,
  daySeventeen: 2,
  faceDown: 3,
  firstAce: 3,
};

export function ExampleSchedule({ screen }: Readonly<{ screen: StoryScreen }>) {
  const earned = WAITS_EARNED[screen];
  if (earned === undefined) return null;
  return (
    <div className="story-schedule">
      <p id="story-schedule-title">Example schedule</p>
      <ol aria-labelledby="story-schedule-title">
        {WAITS.map(({ wait, earns }, index) => (
          <li
            key={wait}
            data-earned={index < earned || undefined}
            aria-current={index === earned - 1 ? 'step' : undefined}
          >
            <span className="story-schedule-bar" />
            <span>
              {wait}
              {earns && <b> {earns}</b>}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
