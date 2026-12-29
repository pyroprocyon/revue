/** Where each star stands, as a share of the box, with its radius and opacity. The left side stays free for words. */
const STARS = [
  [58, 4, 1.2, 0.6],
  [62, 21, 0.7, 0.3],
  [66, 9, 0.8, 0.5],
  [70, 30, 1, 0.45],
  [72, 3, 0.7, 0.4],
  [75, 16, 1.3, 0.6],
  [79, 25, 0.7, 0.35],
  [82, 7, 0.9, 0.5],
  [85, 36, 0.8, 0.4],
  [88, 18, 1.1, 0.6],
  [91, 4, 0.8, 0.4],
  [93, 28, 0.7, 0.35],
  [95, 12, 1.2, 0.55],
  [97, 40, 0.9, 0.4],
  [64, 41, 0.8, 0.3],
] as const;

export function NightStars() {
  return (
    <svg aria-hidden="true" className="night-stars">
      {STARS.map(([x, y, radius, opacity]) => (
        <circle key={x} cx={`${x}%`} cy={`${y}%`} r={radius} opacity={opacity} />
      ))}
    </svg>
  );
}
