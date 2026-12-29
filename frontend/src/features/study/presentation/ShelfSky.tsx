import { NightStars } from './NightStars';

/** A night behind the shelf. The hand gives it the color of the card in front. */
export function ShelfSky() {
  return (
    <span aria-hidden="true" className="shelf-sky">
      <NightStars />
    </span>
  );
}
