import './study-page.css';
import './flash-card.css';
import { ArrowRight, Lightbulb, Repeat2 } from 'lucide-react';
import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { blueAccentButton } from '../../../shared/ui/buttonStyles';
import { FocusRequestContext, InteractionPausedContext } from '../../../shared/ui/FocusRequestContext';
import { useActionFrame } from '../../../shared/ui/useActionFrame';
import { RatingButtons } from './RatingButtons';
import { CardDetails } from './ReviewDetail';

// A two-sided card, like a paper flashcard: the question on the front, the answer on the back.
// Checking the answer is deliberate; tapping the card surface never flips it. After reveal,
// explicit buttons let the student reread either side. Both sides share one grid cell.

type FlashCardProps = {
  card: {
    question: string;
    answer: string;
    source: string | null;
    explanation: string | null;
    memoryHook?: string | null;
  };
  publisherName: string | null;
  ratingControls: ReactNode;
  learnerAnswer?: string;
  questionDetails?: ReactNode;
  renderRevealActions?: (reveal: () => void) => ReactNode;
  showRecallHint?: boolean;
  savedReview?: boolean;
  position: { index: number; total: number };
  positionLabel?: string;
  /** The controls shown after reveal, measured before reveal so the card can be sized to leave room for them. */
  measuredControls?: ReactNode;
};

const sideSwitch = 'pressable rounded-full text-label font-semibold pointer-coarse:active:transform-none!';

const sideText =
  'mx-auto w-full max-w-lg text-title font-bold tracking-tight text-center text-balance whitespace-pre-wrap outline-none';

// Longer saved answers step down on short phones, so the ratings stay on screen for typical cards.
const LONG_ANSWER_LENGTH = 60;
const compactLongAnswer = `${sideText} short-phone:text-section`;
const REVEALED_CARD_GAP = 20;
const MINIMUM_CARD_GAP = 12;
const MINIMUM_GAP_FOR_EXPANSION = 40;
const FITTED_TEXT_SIZE = '--review-fitted-text-size';
const FITTED_CARD_HEIGHT = '--review-fitted-card-height';
type AnswerSize = { rem: number; maxLines: number };

function spaceTaken(block: Element | null) {
  if (!block || block.getClientRects().length === 0) return 0;
  const { marginBlockStart, marginBlockEnd } = getComputedStyle(block);
  return block.getBoundingClientRect().height + Number.parseFloat(marginBlockStart) + Number.parseFloat(marginBlockEnd);
}

const SMALLER_TEXT_SIZES = ['1.5rem', '1.25rem', '1.125rem'];
const REFERENCE_TYPE_SIZES = [
  { rem: 1.75, maxLines: 3 },
  { rem: 1.5, maxLines: 8 },
  { rem: 1.25, maxLines: Infinity },
];
const WIDE_REFERENCE_TYPE_SIZES = [1.75, 1.625, 1.5, 1.375].map((rem) => ({ rem, maxLines: Infinity }));
const RESPONSE_TYPE_SIZES = [
  { rem: 1.25, maxLines: 2 },
  { rem: 1.125, maxLines: 8 },
  { rem: 1, maxLines: Infinity },
];
const WIDE_RESPONSE_TYPE_SIZES = [
  { rem: 1.5, maxLines: 2 },
  { rem: 1.375, maxLines: 4 },
  { rem: 1.25, maxLines: 6 },
];

// Paragraph-length text reads better left-aligned at reading size than as a centered heading.
const PARAGRAPH_LENGTH = 200;
const paragraphText =
  'mx-auto w-full max-w-xl text-left text-body/normal font-medium text-pretty whitespace-pre-wrap outline-none sm:text-section sm:leading-normal';

const isParagraph = (text: string) => text.trim().length > PARAGRAPH_LENGTH;

function sideTextStyle(text: string, referenceOnly: boolean) {
  if (isParagraph(text)) return paragraphText;
  if (!referenceOnly) return `review-question-text ${sideText}`;
  const style = text.trim().length > LONG_ANSWER_LENGTH ? compactLongAnswer : sideText;
  return `review-reference-text ${style}`;
}

function stickyHeaderBottom(frame: Element) {
  const header = frame.closest('.study-layout')?.querySelector('.phone-page-header');
  return header && getComputedStyle(header).position === 'sticky' ? header.getBoundingClientRect().bottom : 0;
}

function keepSideTextInView(heading: HTMLElement | null, answerShown: boolean) {
  if (!heading) return;
  const frame = heading.closest('.review-card-frame');
  if (!frame) return;
  const comparisonReading = heading.closest('.review-reading:has(.review-answer-comparison)');
  if (comparisonReading) comparisonReading.scrollTop = 0;
  const content = heading.closest('.review-card-content');
  const scrollArea =
    content && content.scrollHeight > content.clientHeight && getComputedStyle(content).overflowY === 'auto'
      ? content
      : null;
  const scrollBounds = scrollArea?.getBoundingClientRect();
  const visibleTop = scrollBounds?.top ?? stickyHeaderBottom(frame);
  const visibleBottom = scrollBounds?.bottom ?? window.visualViewport?.height ?? window.innerHeight;
  const frameTop = frame.getBoundingClientRect().top;
  const textTop = frameTop + heading.offsetTop;
  const textBottom = textTop + heading.offsetHeight;
  const visibleHeight = visibleBottom - visibleTop;
  const textFitsFromFrameTop = textBottom - frameTop <= visibleHeight;
  const textIsTallerThanViewport = heading.offsetHeight > visibleHeight;
  if (scrollArea && textIsTallerThanViewport) {
    const lineHeight = Number.parseFloat(getComputedStyle(heading).lineHeight);
    if (heading.offsetTop + lineHeight <= visibleHeight) {
      scrollArea.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
  }
  const textInset = textIsTallerThanViewport ? 8 : Math.min(8, visibleHeight - heading.offsetHeight);
  const textStart = textTop - textInset;
  // The page moves only as far as the text needs, so the ratings below move as little as possible.
  const nearestStart = Math.max(frameTop, Math.min(textStart, visibleTop));
  const cardStart = answerShown && !scrollArea ? nearestStart : frameTop;
  const targetTop = textFitsFromFrameTop ? cardStart : textStart;
  if (targetTop < visibleTop || textBottom > visibleBottom) {
    (scrollArea ?? window).scrollBy({ top: targetTop - visibleTop, behavior: 'instant' });
  }
}

function fitAnswerText(answer: HTMLElement, sizes: AnswerSize[], fitsHeight: (rem: number) => boolean) {
  for (const { rem, maxLines } of sizes) {
    answer.style.setProperty(FITTED_TEXT_SIZE, `${rem}rem`);
    const linesFit =
      maxLines === Infinity ||
      answer.offsetHeight <= maxLines * Number.parseFloat(getComputedStyle(answer).lineHeight) + 1;
    if (linesFit && fitsHeight(rem)) return rem;
  }
  answer.style.removeProperty(FITTED_TEXT_SIZE);
  return undefined;
}

// A tall card stretches the Trial past the screen, but only until the tap.
function heightPastScreen(frame: HTMLElement) {
  const layout = frame.closest<HTMLElement>('.study-layout');
  return layout ? layout.offsetHeight - Number.parseFloat(getComputedStyle(layout).minHeight) : 0;
}

function fitSideText(text: HTMLElement, availableHeight: number) {
  text.style.removeProperty(FITTED_TEXT_SIZE);
  if (availableHeight === 0) return;
  const face = text.closest('.review-face')!;
  const heightOf = (part: string) => face.querySelector<HTMLElement>(part)?.offsetHeight ?? 0;
  // The rows above and below the text are equally tall, so the text stays centered.
  const rowsHeight = 2 * Math.max(heightOf('.review-strip'), heightOf('.review-credit'));
  for (const size of SMALLER_TEXT_SIZES) {
    if (rowsHeight + heightOf('.review-reading') <= availableHeight - MINIMUM_CARD_GAP) return;
    text.style.setProperty(FITTED_TEXT_SIZE, size);
  }
}

function fitSavedAnswer(frame: HTMLElement, availableHeight: number) {
  const answer = frame.querySelector<HTMLElement>('.review-reference-text');
  if (!answer) return;
  const fitsFrame = () => frame.offsetHeight <= availableHeight - REVEALED_CARD_GAP;
  const fits = availableHeight > 0 && fitAnswerText(answer, REFERENCE_TYPE_SIZES, fitsFrame) !== undefined;
  if (!fits) fitSideText(answer, availableHeight);
}

function fitComparison(frame: HTMLElement) {
  const reference = frame.querySelector<HTMLElement>('.review-comparison-reference');
  const response = frame.querySelector<HTMLElement>('.review-comparison-response');
  const reading = response?.closest<HTMLElement>('.review-reading');
  if (!reference || !response || !reading) return;
  const wide = window.matchMedia?.('(min-width: 40rem)').matches;
  const referenceSizes = wide ? WIDE_REFERENCE_TYPE_SIZES : REFERENCE_TYPE_SIZES;
  const responseSizes = wide ? WIDE_RESPONSE_TYPE_SIZES : RESPONSE_TYPE_SIZES;
  const fitsReadingArea = () => reading.scrollHeight <= reading.clientHeight;
  response.style.setProperty(FITTED_TEXT_SIZE, `${responseSizes.at(-1)!.rem}rem`);
  const referenceSize = fitAnswerText(reference, referenceSizes, fitsReadingArea);
  if (referenceSize === undefined) {
    response.style.removeProperty(FITTED_TEXT_SIZE);
    return;
  }
  fitAnswerText(response, responseSizes, (size) => size < referenceSize && fitsReadingArea());
}

// Safari's engine first lays out a page without the content that is changing, and scrolls a short page up to fit that.
function keepPageAt(scrollTop: number) {
  if (window.scrollY !== scrollTop) window.scrollTo({ top: scrollTop, behavior: 'instant' });
}

function canAnimateReveal(dock: HTMLElement) {
  return typeof dock.animate === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function cardTurnTiming(turningCard: Element): KeyframeAnimationOptions {
  const turn = getComputedStyle(turningCard);
  return { duration: Number.parseFloat(turn.transitionDuration) * 1000, easing: turn.transitionTimingFunction };
}

function slideDock(dock: HTMLElement, start: DOMRect, timing: KeyframeAnimationOptions) {
  const settled = dock.getBoundingClientRect();
  const rise = start.top - settled.top;
  if (settled.height === 0 || rise <= 0) return null;
  // The dock slides at its full size. Growing its height laid out and repainted the ratings on every frame, which made
  // frames late at 4× CPU.
  const slide = dock.animate([{ translate: `0 ${rise}px` }, { translate: '0 0' }], timing);
  const bottomStays = Math.abs(settled.bottom - start.bottom) < 1;
  if (!bottomStays) return slide;
  // On a phone the dock takes its space from the card. The card keeps that space until the dock covers it, because
  // otherwise a tall card is cut off at the tap.
  const marginBlockStart = `${Number.parseFloat(getComputedStyle(dock).marginTop) - rise}px`;
  return dock.animate([{ marginBlockStart }, { marginBlockStart }], timing);
}

function holdInPlace(element: HTMLElement, place: DOMRect, settledTop: number, timing: KeyframeAnimationOptions) {
  const start = element.getBoundingClientRect();
  const offsetX = place.left - start.left;
  const placeBox = { width: `${place.width}px`, right: 'auto' };
  return element.animate(
    [
      { ...placeBox, translate: `${offsetX}px ${place.top - start.top}px` },
      { ...placeBox, translate: `${offsetX}px ${place.top - settledTop}px` },
    ],
    timing,
  );
}

function rotationOf(transform: unknown) {
  const matrix = new DOMMatrixReadOnly(String(transform));
  return (Math.atan2(matrix.m31, matrix.m11) * 180) / Math.PI;
}

function cubicBezierTimeAt(easing: string, progress: number) {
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

type CardTurn = { animation: Animation; from: number; to: number; timing: ComputedEffectTiming };

function currentTurn(turningCard: Element): CardTurn | undefined {
  const animation = turningCard.getAnimations?.()[0];
  const effect = animation?.effect;
  if (!animation || !(effect instanceof KeyframeEffect)) return undefined;
  const [from, to] = effect.getKeyframes().map((keyframe) => rotationOf(keyframe.transform));
  return { animation, from, to, timing: effect.getComputedTiming() };
}

const EDGE_ON_ANGLE = 90;
const QUESTION_SHADE_CLEAR_ANGLE = 40;
const ANSWER_SHADE_CLEAR_ANGLE = 125;

function swapFacesWhenEdgeOn({ animation, from, to, timing }: CardTurn, turningCard: Element) {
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

function shadeFacesAsTheyTurn(turn: CardTurn, turningCard: Element) {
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

export function FlashCard({
  card,
  publisherName,
  ratingControls,
  learnerAnswer,
  questionDetails,
  renderRevealActions,
  showRecallHint = true,
  savedReview = false,
  position,
  positionLabel = `Card ${position.index + 1} of ${position.total}`,
  measuredControls = <RatingButtons onRate={() => undefined} />,
}: Readonly<FlashCardProps>) {
  const [answerShown, setAnswerShown] = useState(false);
  const [showingBack, setShowingBack] = useState(false);
  const recallHintId = useId();
  const questionRef = useRef<HTMLHeadingElement>(null);
  const answerRef = useRef<HTMLHeadingElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const trialRatingsShown = answerShown && !savedReview;
  const savedAnswerShown = answerShown && savedReview;
  useActionFrame(dockRef, !trialRatingsShown);
  const ratingMeasureRef = useRef<HTMLDivElement>(null);
  const referenceFrameSize = useRef({ width: 0, viewportHeight: 0, ratingsHeight: 0, height: 0 });
  const questionControlsSpace = useRef(0);
  const revealStart = useRef<{ actions: DOMRect; dock: DOMRect; scrollTop: number } | null>(null);
  const fadingRevealRef = useRef<HTMLDivElement>(null);
  const recallHintDescription = showRecallHint && !answerShown ? recallHintId : undefined;
  const requestFocus = useContext(FocusRequestContext);
  const interactionsPaused = useContext(InteractionPausedContext);
  const newSideToShow = useRef(false);
  const beforeReveal = recallHintDescription ? (
    <p
      id={recallHintDescription}
      className="flex min-h-target items-center gap-2 rounded-control border border-line bg-saved-set-soft px-3 py-2 text-label font-semibold text-saved-set"
    >
      <Lightbulb aria-hidden="true" className="size-7 shrink-0 rounded-inset bg-surface p-1.5" />
      Say the answer to yourself.
    </p>
  ) : (
    questionDetails
  );
  useEffect(() => {
    requestFocus((showingBack ? answerRef : questionRef).current);
    newSideToShow.current = true;
  }, [showingBack, answerShown, requestFocus]);

  useEffect(() => {
    if (interactionsPaused || !newSideToShow.current) return;
    newSideToShow.current = false;
    keepSideTextInView((showingBack ? answerRef : questionRef).current, answerShown);
  }, [interactionsPaused, showingBack, answerShown]);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    const content = frame?.parentElement;
    const review = content?.parentElement;
    const ratingMeasure = ratingMeasureRef.current;
    if (!frame || !content || !review || !ratingMeasure) return;
    const editor = content.querySelector<HTMLDetailsElement>('.review-card-controls > details');
    const fittedTexts = savedReview ? '.review-question-text' : '.review-question-text, .review-reference-text';

    const fit = () => {
      if (editor?.open) return;
      const width = frame.clientWidth;
      const viewportHeight = window.innerHeight;
      const ratingsHeight = ratingMeasure.getBoundingClientRect().height;
      const previous = referenceFrameSize.current;
      const resized =
        width !== previous.width ||
        viewportHeight !== previous.viewportHeight ||
        ratingsHeight !== previous.ratingsHeight;
      const { paddingBlockStart, paddingBlockEnd } = getComputedStyle(content);
      const topPadding = Number.parseFloat(paddingBlockStart);
      // Focus practice's controls after reveal are shorter than Write an answer plus Show answer, so the card leaves
      // room for the taller of the two. It keeps that room after reveal, so the card doesn't resize.
      if (savedReview && !savedAnswerShown) {
        questionControlsSpace.current =
          spaceTaken(content.querySelector('.review-card-controls')) +
          Number.parseFloat(paddingBlockEnd) +
          spaceTaken(dockRef.current);
      }
      const controlsHeight = Math.max(ratingsHeight, questionControlsSpace.current - REVEALED_CARD_GAP);
      const roomHeight = review.clientHeight - (savedReview ? 0 : heightPastScreen(frame));
      const availableHeight = ratingsHeight ? roomHeight - topPadding - controlsHeight : 0;
      const maximumHeight = availableHeight - REVEALED_CARD_GAP;
      if (!savedAnswerShown || resized) {
        for (const text of frame.querySelectorAll<HTMLElement>(fittedTexts)) fitSideText(text, availableHeight);
      }
      if (!savedReview) return;
      if (!learnerAnswer || resized) {
        frame.style.removeProperty(FITTED_CARD_HEIGHT);
        fitSavedAnswer(frame, availableHeight);
        const { height } = frame.getBoundingClientRect();
        referenceFrameSize.current = { width, viewportHeight, ratingsHeight, height };
      }

      const naturalHeight = referenceFrameSize.current.height;
      const height = availableHeight - naturalHeight > MINIMUM_GAP_FOR_EXPANSION ? maximumHeight : naturalHeight;
      frame.style.setProperty(FITTED_CARD_HEIGHT, `${height}px`);

      fitComparison(frame);
    };
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(review);
    resize.observe(ratingMeasure);
    window.addEventListener('resize', fit);
    editor?.addEventListener('toggle', fit);
    document.fonts?.addEventListener('loadingdone', fit);
    return () => {
      resize.disconnect();
      window.removeEventListener('resize', fit);
      editor?.removeEventListener('toggle', fit);
      document.fonts?.removeEventListener('loadingdone', fit);
    };
  }, [savedAnswerShown, learnerAnswer, savedReview]);

  useLayoutEffect(() => {
    const turningCard = frameRef.current?.firstElementChild;
    const turn = turningCard && currentTurn(turningCard);
    if (!turningCard || !turn) return;
    swapFacesWhenEdgeOn(turn, turningCard);
    shadeFacesAsTheyTurn(turn, turningCard);
  }, [showingBack]);

  useLayoutEffect(() => {
    const dock = dockRef.current;
    const fadingReveal = fadingRevealRef.current;
    const turningCard = frameRef.current?.firstElementChild;
    const start = revealStart.current;
    revealStart.current = null;
    if (start === null) return;
    keepPageAt(start.scrollTop);
    if (!dock || !fadingReveal || !turningCard || !canAnimateReveal(dock)) return;

    const timing = cardTurnTiming(turningCard);
    const settledTop = fadingReveal.getBoundingClientRect().top;
    const slide = trialRatingsShown ? slideDock(dock, start.dock, timing) : null;
    const hold = holdInPlace(fadingReveal, start.actions, settledTop, timing);
    if (slide) {
      slide.onfinish = () => {
        const focused = document.activeElement;
        if (focused === answerRef.current) {
          keepSideTextInView(answerRef.current, true);
        } else if (
          focused instanceof HTMLButtonElement &&
          dock.contains(focused) &&
          focused.matches(':focus-visible')
        ) {
          focused.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
        }
      };
    }
    return () => {
      hold.cancel();
      if (slide) slide.onfinish = null;
      for (const animation of dock.getAnimations()) animation.cancel();
    };
  }, [answerShown, trialRatingsShown]);

  function revealAnswer() {
    setAnswerShown(true);
    setShowingBack(true);
  }

  const revealActions = renderRevealActions?.(revealAnswer) ?? (
    <button
      type="button"
      onClick={revealAnswer}
      aria-describedby={recallHintDescription}
      className={`${blueAccentButton} w-full [--focus-ring-color:var(--color-saved-set)] pointer-coarse:active:transform-none!`}
    >
      Show answer
      <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
    </button>
  );

  return (
    <div className={`active-review-card relative flex flex-1 flex-col ${savedReview ? 'saved-review-card' : ''}`}>
      <div ref={ratingMeasureRef} className="review-rating-measure" aria-hidden="true" inert>
        {measuredControls}
      </div>
      <div className="review-card-content screen-enter">
        <div ref={frameRef} className="review-card-frame">
          {/* No perspective, so the turn draws flat: the card narrows to its edge and widens back in place.
              The 3D turn stuttered on an iPhone in Review and Focus practice (December 11, 2026). */}
          <div
            data-card-frame
            className={`grid flex-1 transition-transform duration-(--duration-flip) ease-card-turn ${showingBack ? 'rotate-y-180' : 'rotate-y-0'}`}
          >
            <CardSide
              label="Question"
              progress={positionLabel}
              hidden={showingBack}
              headerAction={
                <SideSwitch
                  to="answer"
                  onClick={revealAnswer}
                  className={`${sideSwitch}${answerShown ? '' : ' invisible'}`}
                  aria-hidden={!answerShown}
                  inert={!answerShown}
                />
              }
              footer={
                <div className="review-credit">
                  <p>{attributionText(publisherName)}</p>
                </div>
              }
            >
              <h2
                ref={questionRef}
                tabIndex={-1}
                aria-describedby={recallHintDescription}
                className={sideTextStyle(card.question, false)}
              >
                {card.question}
              </h2>
            </CardSide>
            <CardSide
              label="Answer"
              progress={learnerAnswer ? positionLabel : undefined}
              hidden={!showingBack}
              back
              headerAction={<SideSwitch to="question" onClick={() => setShowingBack(false)} className={sideSwitch} />}
              footer={
                (card.source || card.explanation || card.memoryHook) && (
                  <div className="review-credit">
                    <CardDetails source={card.source} explanation={card.explanation} tip={card.memoryHook} />
                  </div>
                )
              }
            >
              {learnerAnswer ? (
                <div className="review-answer-comparison">
                  <div>
                    <p className="review-reference-label">Reference</p>
                    <h2 ref={answerRef} tabIndex={-1} className="review-comparison-reference outline-none">
                      {card.answer}
                    </h2>
                  </div>
                  <div>
                    <p>Your response</p>
                    <p className="review-comparison-response">{learnerAnswer}</p>
                  </div>
                </div>
              ) : (
                <h2 ref={answerRef} tabIndex={-1} className={sideTextStyle(card.answer, true)}>
                  {card.answer}
                </h2>
              )}
            </CardSide>
          </div>
        </div>
        {!answerShown && (
          <div className="review-card-controls mt-3 flex flex-col gap-2 empty:hidden short-phone:mt-2 sm:mt-4">
            {beforeReveal}
          </div>
        )}
      </div>
      <div
        ref={dockRef}
        onClickCapture={(event) => {
          const dock = event.currentTarget;
          const actions = dock.firstElementChild;
          if (!answerShown && actions) {
            revealStart.current = {
              actions: actions.getBoundingClientRect(),
              dock: dock.getBoundingClientRect(),
              scrollTop: window.scrollY,
            };
          }
        }}
        onFocusCapture={(event) => {
          for (const animation of event.currentTarget.getAnimations?.() ?? []) animation.finish();
        }}
        className={`review-dock mt-2 empty:hidden ${answerShown && ratingControls != null ? 'review-dock-after-reveal' : ''}`}
      >
        {answerShown
          ? ratingControls != null && (
              <div className="group/reveal relative">
                <div
                  ref={fadingRevealRef}
                  inert
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 animate-review-actions-out group-focus-within/reveal:hidden motion-reduce:hidden"
                >
                  {revealActions}
                </div>
                <div className="review-ratings-reveal relative animate-review-actions-in focus-within:opacity-100!">
                  {ratingControls}
                </div>
              </div>
            )
          : revealActions}
      </div>
    </div>
  );
}

const attributionText = (publisherName: string | null) =>
  publisherName === null ? 'Personal card' : `Published by ${publisherName}`;

type SideSwitchProps = Omit<ComponentProps<'button'>, 'type' | 'aria-label' | 'children'> & {
  to: 'answer' | 'question';
};

function SideSwitch({ to, ...buttonProps }: Readonly<SideSwitchProps>) {
  return (
    <button type="button" aria-label={`Back to ${to}`} {...buttonProps}>
      <Repeat2 aria-hidden="true" className="size-4 shrink-0" />
      <span>
        <span className="review-switch-prefix">Back to </span>
        <span className="review-switch-side">{to}</span>
      </span>
    </button>
  );
}

type CardSideProps = {
  label: string;
  hidden: boolean;
  progress?: string;
  back?: boolean;
  headerAction: ReactNode;
  footer: ReactNode;
  children: ReactNode;
};

function CardSide({ label, hidden, progress, back = false, headerAction, footer, children }: Readonly<CardSideProps>) {
  return (
    <section
      inert={hidden}
      aria-hidden={hidden}
      className={`review-face ${back ? 'review-back revealed-answer-surface -scale-x-100' : 'review-front pearl-card-inset'}`}
    >
      <div className="review-strip">
        <p className="review-side-label">{progress ?? label}</p>
        {headerAction}
      </div>
      <section className="review-reading" aria-label={label}>
        <div className="review-copy">{children}</div>
      </section>
      {footer}
      <span className="review-face-shade" />
    </section>
  );
}
