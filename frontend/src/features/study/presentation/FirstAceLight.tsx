import { starShape } from './foilShapes';

/** Around the card, whose middle is at 0, 0. */
const STARS = [
  { x: -96, y: -51, radius: 12 },
  { x: -81, y: 34, radius: 6 },
  { x: -125, y: 3, radius: 5 },
  { x: 94, y: -43, radius: 8 },
  { x: 110, y: 10, radius: 13 },
  { x: 83, y: 51, radius: 5 },
  { x: 139, y: -34, radius: 5 },
] as const;

/** Still gold rays and stars, while the learner has exactly one Ace. */
export function FirstAceLight() {
  return (
    <span aria-hidden="true" className="first-ace-light">
      <svg viewBox="-230 -230 460 460">
        {STARS.map((star) => (
          <path key={star.x} d={starShape(star)} />
        ))}
      </svg>
    </span>
  );
}
