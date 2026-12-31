// How a two-sided card turns: when its faces swap and how each side shades.

export function cardTurnTiming(turningCard: Element): KeyframeAnimationOptions {
  const turn = getComputedStyle(turningCard);
  return { duration: Number.parseFloat(turn.transitionDuration) * 1000, easing: turn.transitionTimingFunction };
}

function rotationOf(transform: unknown) {
  const matrix = new DOMMatrixReadOnly(String(transform));
  return (Math.atan2(matrix.m31, matrix.m11) * 180) / Math.PI;
}

export function cubicBezierTimeAt(easing: string, progress: number) {
  const [x1, y1, x2, y2] = (easing.match(/-?\d*\.?\d+/g) ?? []).map(Number);
  if (y2 === undefined) return undefined;
  const along = (first: number, second: number, t: number) =>
    3 * (1 - t) ** 2 * t * first + 3 * (1 - t) * t ** 2 * second + t ** 3;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 30; step += 1) {
    const middle = (low + high) / 2;
    if (along(y1, y2, middle) < progress) low = middle;
    else high = middle;
  }
  return along(x1, x2, (low + high) / 2);
}

export type CardTurn = { animation: Animation; from: number; to: number; timing: ComputedEffectTiming };

export function currentTurn(turningCard: Element): CardTurn | undefined {
  const animation = turningCard.getAnimations?.()[0];
  const effect = animation?.effect;
  if (!animation || !(effect instanceof KeyframeEffect)) return undefined;
  const [from, to] = effect.getKeyframes().map((keyframe) => rotationOf(keyframe.transform));
  return { animation, from, to, timing: effect.getComputedTiming() };
}

const EDGE_ON_ANGLE = 90;
const QUESTION_SHADE_CLEAR_ANGLE = 40;
const ANSWER_SHADE_CLEAR_ANGLE = 125;

export function swapFacesWhenEdgeOn({ animation, from, to, timing }: CardTurn, turningCard: Element) {
  const edgeOnProgress = (EDGE_ON_ANGLE - from) / (to - from);
  if (!(edgeOnProgress > 0 && edgeOnProgress < 1)) return;
  const edgeOn = cubicBezierTimeAt(String(timing.easing), edgeOnProgress);
  if (edgeOn === undefined) return;

  const delay = edgeOn * Number(timing.duration);
  for (const face of turningCard.children) {
    for (const swap of face.getAnimations()) {
      if (Math.abs(Number(swap.effect?.getTiming().delay) - delay) >= 1) swap.effect?.updateTiming({ delay });
      // Measured in Chromium: a reversed turn starts at once, while new face transitions start about two frames later.
      if (animation.startTime !== null) swap.startTime = animation.startTime;
    }
  }
}

function shadeAt(clearAngle: number, angle: number) {
  return Math.min(1, Math.max(0, (angle - clearAngle) / (EDGE_ON_ANGLE - clearAngle)));
}

function shadeKeyframes(clearAngle: number, { from, to }: CardTurn): Keyframe[] {
  return [from, clearAngle, EDGE_ON_ANGLE, to]
    .map((angle) => ({ angle, offset: (angle - from) / (to - from) }))
    .filter(({ offset }) => offset >= 0 && offset <= 1)
    .sort((first, second) => first.offset - second.offset)
    .map(({ angle, offset }) => ({ offset, opacity: shadeAt(clearAngle, angle) }));
}

export function shadeFacesAsTheyTurn(turn: CardTurn, turningCard: Element) {
  for (const shade of turningCard.querySelectorAll('.review-face-shade')) {
    for (const previous of shade.getAnimations()) previous.cancel();
    const clearAngle = shade.closest('.review-back') ? ANSWER_SHADE_CLEAR_ANGLE : QUESTION_SHADE_CLEAR_ANGLE;
    const darken = shade.animate(shadeKeyframes(clearAngle, turn), {
      duration: turn.timing.duration,
      easing: turn.timing.easing,
    });
    if (turn.animation.startTime !== null) darken.startTime = turn.animation.startTime;
  }
}
