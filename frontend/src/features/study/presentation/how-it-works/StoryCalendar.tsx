import { variables } from './StoryParts';

const MOST_SLOW_LEAVES = 6;

export function StoryCalendar({ from, to }: Readonly<{ from: number; to: number }>) {
  const days = to - from;
  return (
    <div
      aria-hidden="true"
      className="story-calendar"
      data-quick={days > MOST_SLOW_LEAVES || undefined}
      style={variables({ '--days': days })}
    >
      <CalendarLeaf day={to} />
      {Array.from({ length: days }, (_, index) => {
        const tilt = (index % 2 ? -1 : 1) * (14 + (index % 3) * 9);
        return (
          <span
            key={index}
            className="story-torn-leaf"
            style={variables({ '--order': days - 1 - index, '--tilt': `${tilt}deg` })}
          >
            <CalendarLeaf day={to - 1 - index} />
          </span>
        );
      })}
    </div>
  );
}

function CalendarLeaf({ day }: Readonly<{ day: number }>) {
  return (
    <span className="story-leaf">
      <b>Day</b>
      {day}
    </span>
  );
}
