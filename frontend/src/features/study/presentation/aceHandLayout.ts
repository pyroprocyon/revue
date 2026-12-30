export type HandSpace = Readonly<{ width: number; height: number }>;

const WIDE_HAND_PX = 640;
const CARD_HEIGHT_SHARE = 0.93;
const CARD_RATIO = 5 / 7;
const TURNED_CARD_ROOM = 1.06;
const narrowHand = { cards: 5, turn: 2.2, shrink: 0.055 };
const wideHand = { cards: 9, turn: 1.25, shrink: 0.032 };
const SHELF_PAST_CARDS_PX = 64;
const SHELF_PAST_BUTTONS_PX = 96;
const NARROWEST_SHELF_WITH_BUTTONS_PX = 300;
/** How far past the outermost card, in cards, a leaving card slides while it fades. */
const LEAVING_CARD_SLIDE = 0.35;
const LEAVING_CARD_FADE = 1.4;
/** How sharply the words change places when a card comes to the front. */
const WORDS_FADE = 9;
export const LIGHT_PERCENT_PER_CARD = 46;
const CARDS_STAND_BELOW_HAND_PX = 1;
/** In cards per ms. A tap to the next card peaks near 0.0053, so it never dims the light. */
const FASTEST_FULLY_LIT_MOVE = 0.007;

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

/** How far apart the cards stand. A wide space shows more of them, each turned and shrunk less. */
export function handShape({ width, height }: HandSpace, count: number) {
  const { cards, turn, shrink } = width >= WIDE_HAND_PX ? wideHand : narrowHand;
  const cardHeight = height * CARD_HEIGHT_SHARE;
  const cardWidth = cardHeight * CARD_RATIO;
  const shown = Math.min(cards, Math.max(1, count));
  const step = Math.min(cardWidth * 0.4, (width - cardWidth * TURNED_CARD_ROOM) / Math.max(1, shown - 1));
  return { count, cards, shown, turn, shrink, step, cardWidth, cardHeight, shelfWidth: shelfWidth() };

  /** Undefined fills the space. */
  function shelfWidth() {
    if (count > narrowHand.cards - 1 || (width < WIDE_HAND_PX && count > 1)) return undefined;
    const cardsWidth = (shown - 1) * step + cardWidth;
    if (count <= 1) return Math.min(width, cardsWidth + SHELF_PAST_CARDS_PX);
    return Math.min(width, Math.max(NARROWEST_SHELF_WITH_BUTTONS_PX, cardsWidth + SHELF_PAST_BUTTONS_PX));
  }
}

export type HandShape = ReturnType<typeof handShape>;

/** `position` is the card in front. Between two whole numbers, one card gives way to the next. */
export function placeCard(shape: HandShape, index: number, position: number) {
  const { count, cards, shown, turn, shrink, step, cardWidth } = shape;
  const offset = index - position;
  const distance = Math.abs(offset);
  const furthest = cards - 1;
  const firstShown = clamp(position - furthest / 2, 0, Math.max(0, count - cards));
  const place = clamp(index - firstShown, -LEAVING_CARD_SLIDE, shown - 1 + LEAVING_CARD_SLIDE);
  const pastTheHand = Math.max(0, firstShown - index, index - (firstShown + furthest));
  const cardTurn = clamp(offset, -furthest, furthest) * turn;
  const scale = 1 - Math.min(distance, furthest) * shrink;
  const lowerCornerDrop = (cardWidth / 2) * scale * Math.sin((Math.abs(cardTurn) * Math.PI) / 180);
  return {
    offset,
    x: (place - (shown - 1) / 2) * step,
    lift: lowerCornerDrop - CARDS_STAND_BELOW_HAND_PX,
    turn: cardTurn,
    scale,
    opacity: clamp(1 - pastTheHand * LEAVING_CARD_FADE, 0, 1),
    frontText: clamp((0.6 - distance) * WORDS_FADE, 0, 1),
    cornerText: clamp((distance - 0.5) * WORDS_FADE, 0, 1),
    shade: Math.min(distance, 4) * 0.05,
    light: clamp(offset, -4, 4) * LIGHT_PERCENT_PER_CARD,
  };
}

/** The light is out halfway between two cards, where its color changes, and on fast moves, where it would flicker. */
export function placeShelfLight(shape: HandShape, position: number, cardsPerMs: number) {
  const onTheHand = clamp(position, 0, shape.count - 1);
  const nearnessToOneCard = 1 - 2 * Math.abs(onTheHand - Math.round(onTheHand));
  const calmness = clamp(2 - Math.abs(cardsPerMs) / FASTEST_FULLY_LIT_MOVE, 0, 1);
  return {
    x: placeCard(shape, onTheHand, onTheHand).x,
    strength: nearnessToOneCard * calmness,
  };
}
