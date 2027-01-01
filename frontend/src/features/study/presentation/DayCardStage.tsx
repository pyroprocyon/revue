import './day-card-stage.css';
import type { CSSProperties } from 'react';
import { CardBack } from './CardBack';
import { dateFormat } from '../../../shared/product/dateFormat';
import { DayCard } from './DayCard';
import type { DayCardFinish } from './dayCardFinish';
import { MilestoneStage } from './MilestoneStage';
import { HeartMark } from './RevueHeart';

const tagWeekday = dateFormat({ weekday: 'short' });
const tagDate = dateFormat({ month: 'short', day: 'numeric' });

/** Where each heart lands, as a share of the card's height from its middle. */
const HEARTS = [
  { x: -0.62, y: -0.42, turn: -20, scale: 1.2, color: 'coral' },
  { x: -0.5, y: 0.42, turn: 14, scale: 0.9, color: 'gold' },
  { x: 0.05, y: -0.53, turn: 8, scale: 0.8, color: 'violet' },
  { x: 0.66, y: -0.5, turn: 24, scale: 1.1, color: 'gold' },
  { x: 0.86, y: 0.1, turn: -12, scale: 0.8, color: 'coral' },
  { x: 0.7, y: 0.38, turn: 18, scale: 1, color: 'violet' },
  { x: -0.74, y: 0.05, turn: 30, scale: 0.7, color: 'violet' },
  { x: 0.44, y: 0.5, turn: -24, scale: 0.7, color: 'coral' },
];

/** The day's card, and the next one face down with its date when nothing is left today. A milestone takes its place. */
export function DayCardStage({ day, isNew, next, milestones: [milestone] }: Readonly<DayCardFinish>) {
  if (milestone) return <MilestoneStage milestone={milestone} day={day} />;
  return (
    <div className="day-card-stage" aria-hidden="true" data-has-next={next !== null || undefined}>
      {isNew && <Burst />}
      <div className="day-card-turn">
        <DayCard day={day} />
        {isNew && (
          <div className="finish-card face-down-card day-card-old-side">
            <CardBack />
          </div>
        )}
      </div>
      {next && (
        <div className="day-card-next">
          <div className="finish-card face-down-card">
            <CardBack />
          </div>
          <p className="day-card-tag">
            <span>{tagWeekday(next.date)}</span>
            <b>{tagDate(next.date)}</b>
          </p>
        </div>
      )}
    </div>
  );
}

function Burst() {
  return (
    <>
      <div className="day-card-stage-rays" />
      <div className="day-card-hearts">
        {HEARTS.map(({ x, y, turn, scale, color }) => (
          <span
            key={`${x} ${y}`}
            style={
              {
                '--x': x,
                '--y': y,
                '--turn': `${turn}deg`,
                '--scale': scale,
                color: `var(--finish-heart-${color})`,
              } as CSSProperties
            }
          >
            <HeartMark className="day-card-heart" />
          </span>
        ))}
      </div>
    </>
  );
}
