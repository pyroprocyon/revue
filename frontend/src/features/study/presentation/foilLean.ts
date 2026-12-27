import { hasSettled, springToward, type Moving } from './settlingSpring';

const LEAN_ACROSS_DEG = 13;
const LEAN_UP_DEG = 9;
const COLOR_SLIDE_PERCENT = 26;

/** Where the light is on a card, from -1 at its left or top edge to 1 at its right or bottom edge. */
type LightSpot = Readonly<{ across: number; down: number }>;

const IN_THE_MIDDLE: LightSpot = { across: 0, down: 0 };
const AT_REST: Moving = { position: 0, velocity: 0 };
const withinTheCard = (value: number) => Math.min(1, Math.max(-1, value));

export function followingLight() {
  let target = IN_THE_MIDDLE;
  let across = AT_REST;
  let down = AT_REST;
  return {
    moveTo(spot: LightSpot) {
      target = { across: withinTheCard(spot.across), down: withinTheCard(spot.down) };
    },
    rest() {
      target = IN_THE_MIDDLE;
    },
    keepsMovingAfter(elapsed: number) {
      across = springToward(target.across, across, elapsed);
      down = springToward(target.down, down, elapsed);
      if (!hasSettled(target.across, across) || !hasSettled(target.down, down)) return true;
      across = { position: target.across, velocity: 0 };
      down = { position: target.down, velocity: 0 };
      return false;
    },
    spot: (): LightSpot => ({ across: across.position, down: down.position }),
  };
}

export function leanToward({ across, down }: LightSpot) {
  if (across === 0 && down === 0) return '';
  return ` perspective(700px) rotateY(${(across * LEAN_ACROSS_DEG).toFixed(2)}deg) rotateX(${(-down * LEAN_UP_DEG).toFixed(2)}deg)`;
}

export function foilOf(card: HTMLElement) {
  const colors = card.querySelector<HTMLElement>('.royal-foil-colors');
  if (!colors) return undefined;
  const sparkles = [...card.querySelectorAll<HTMLElement>('.royal-sparkle')].map((sparkle) => ({
    sparkle,
    across: 2 * Number(sparkle.style.getPropertyValue('--across')) - 1,
  }));
  let shown: number | undefined;
  return {
    shine(across: number) {
      const light = withinTheCard(across);
      if (light === shown) return;
      shown = light;
      colors.style.transform = `translateX(${(light * COLOR_SLIDE_PERCENT).toFixed(2)}%)`;
      for (const { sparkle, across: place } of sparkles) {
        const size = Math.max(0.55, 1.45 - Math.abs(place - light) * 1.1);
        sparkle.style.transform = `scale(${size.toFixed(3)})`;
      }
    },
  };
}
