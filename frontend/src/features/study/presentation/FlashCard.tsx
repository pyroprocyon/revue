import { ArrowRight, Lightbulb, Repeat2 } from 'lucide-react';
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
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
};

const sideSwitch =
  'pressable -mr-2 min-h-12 rounded-control px-2 text-label font-semibold text-accent pointer-coarse:active:transform-none!';

const sideText =
  'mx-auto w-full max-w-lg text-title font-bold tracking-tight text-center text-balance whitespace-pre-wrap outline-none sm:text-[2rem] sm:leading-tight';

// Longer saved answers step down on short phones, so the ratings stay on screen for typical cards.
const LONG_ANSWER_LENGTH = 60;
const compactLongAnswer = `${sideText} short-phone:text-section short-phone:leading-tight`;
const DOCK_REVEAL_MS = 240;
const REVEALED_CARD_GAP = 18;
const MINIMUM_GAP_FOR_EXPANSION = 40;
const FITTED_ANSWER_SIZE = '--review-fitted-answer-size';
const FITTED_CARD_HEIGHT = '--review-fitted-card-height';
const COMPARISON_TYPE_SIZES = [
  { fontSize: '1.25rem', maxLines: 2 },
  { fontSize: '1.125rem', maxLines: 6 },
];
const REFERENCE_TYPE_SIZES = [
  { fontSize: '1.75rem', maxLines: 3 },
  { fontSize: '1.5rem', maxLines: 8 },
  { fontSize: '1.25rem', maxLines: Infinity },
];

// Paragraph-length text reads better left-aligned at reading size than as a centered heading.
const PARAGRAPH_LENGTH = 200;
const paragraphText =
  'mx-auto w-full max-w-xl text-left text-lg/normal font-medium text-pretty whitespace-pre-wrap outline-none sm:text-section sm:leading-normal';

const isParagraph = (text: string) => text.trim().length > PARAGRAPH_LENGTH;

function sideTextStyle(text: string, referenceOnly: boolean) {
  if (isParagraph(text)) return paragraphText;
  if (!referenceOnly) return sideText;
  const style = text.trim().length > LONG_ANSWER_LENGTH ? compactLongAnswer : sideText;
  return `review-reference-text ${style}`;
}

function keepSideTextInView(heading: HTMLElement | null) {
  if (!heading) return;
  const frame = heading.closest('.review-card-frame');
  if (!frame) return;
  const header = frame.closest('.study-layout')?.querySelector('.phone-page-header');
  const content = heading.closest('.review-card-content');
  const scrollArea =
    content && content.scrollHeight > content.clientHeight && getComputedStyle(content).overflowY === 'auto'
      ? content
      : null;
  const scrollBounds = scrollArea?.getBoundingClientRect();
  const headerBottom =
    header && getComputedStyle(header).position === 'sticky' ? header.getBoundingClientRect().bottom : 0;
  const visibleTop = scrollBounds?.top ?? headerBottom;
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
  const targetTop = textFitsFromFrameTop ? frameTop : textTop - textInset;
  if (targetTop < visibleTop || textBottom > visibleBottom) {
    (scrollArea ?? window).scrollBy({ top: targetTop - visibleTop, behavior: 'instant' });
  }
}

function fitAnswerText(
  frame: HTMLElement,
  answers: HTMLElement[],
  sizes: typeof COMPARISON_TYPE_SIZES,
  fitsHeight: () => boolean,
) {
  for (const { fontSize, maxLines } of sizes) {
    frame.style.setProperty(FITTED_ANSWER_SIZE, fontSize);
    const linesFit = answers.every((answer) => {
      const lineHeight = Number.parseFloat(getComputedStyle(answer).lineHeight);
      return Math.round(answer.offsetHeight / lineHeight) <= maxLines;
    });
    if (linesFit && fitsHeight()) return true;
  }
  frame.style.removeProperty(FITTED_ANSWER_SIZE);
  return false;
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
}: Readonly<FlashCardProps>) {
  const [answerShown, setAnswerShown] = useState(false);
  const [showingBack, setShowingBack] = useState(false);
  const recallHintId = useId();
  const questionRef = useRef<HTMLHeadingElement>(null);
  const answerRef = useRef<HTMLHeadingElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const ratingMeasureRef = useRef<HTMLDivElement>(null);
  const referenceFrameHeight = useRef(0);
  const revealDockHeight = useRef<number | null>(null);
  const dockResize = useRef<Animation | null>(null);
  const recallHintDescription = showRecallHint && !answerShown ? recallHintId : undefined;
  const requestFocus = useContext(FocusRequestContext);
  const details = (
    <CardDetails
      source={card.source}
      explanation={answerShown ? card.explanation : null}
      tip={answerShown ? card.memoryHook : null}
    />
  );
  const beforeReveal = recallHintDescription ? (
    <p
      id={recallHintDescription}
      className="flex min-h-12 items-center gap-2 rounded-control border border-line bg-accent-soft px-3 py-2 text-label font-semibold text-accent"
    >
      <Lightbulb aria-hidden="true" className="size-7 shrink-0 rounded-inset bg-surface p-1.5" />
      Say the answer to yourself.
    </p>
  ) : (
    questionDetails
  );
  useEffect(() => {
    const heading = (showingBack ? answerRef : questionRef).current;
    requestFocus(heading);
    keepSideTextInView(heading);
  }, [showingBack, requestFocus]);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    const content = frame?.parentElement;
    const review = content?.parentElement;
    const ratingMeasure = ratingMeasureRef.current;
    if (!frame || !content || !review || !ratingMeasure) return;

    const fit = () => {
      const ratingsHeight = ratingMeasure.getBoundingClientRect().height;
      const topPadding = Number.parseFloat(getComputedStyle(content).paddingBlockStart);
      const availableHeight = ratingsHeight ? review.clientHeight - topPadding - ratingsHeight : 0;
      const maximumHeight = availableHeight - REVEALED_CARD_GAP;
      frame.style.removeProperty(FITTED_ANSWER_SIZE);
      delete frame.dataset.centeredComparison;

      if (!learnerAnswer) {
        frame.style.removeProperty(FITTED_CARD_HEIGHT);
        const reference = frame.querySelector<HTMLElement>('.review-reference-text');
        if (reference && ratingsHeight) {
          fitAnswerText(frame, [reference], REFERENCE_TYPE_SIZES, () => frame.offsetHeight <= maximumHeight);
        }
        referenceFrameHeight.current = frame.getBoundingClientRect().height;
      }

      const naturalHeight = referenceFrameHeight.current;
      const height = availableHeight - naturalHeight > MINIMUM_GAP_FOR_EXPANSION ? maximumHeight : naturalHeight;
      frame.style.setProperty(FITTED_CARD_HEIGHT, `${height}px`);

      const comparison = frame.querySelector<HTMLElement>('.review-answer-comparison');
      const reading = comparison?.closest<HTMLElement>('.review-reading');
      if (comparison && reading && ratingsHeight) {
        const answers = Array.from(comparison.querySelectorAll<HTMLElement>('.review-answer-text'));
        const fitsReadingArea = () => reading.scrollHeight <= reading.clientHeight;
        fitAnswerText(frame, answers, COMPARISON_TYPE_SIZES, fitsReadingArea);
        if (fitsReadingArea()) frame.dataset.centeredComparison = '';
      }
    };
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(review);
    resize.observe(ratingMeasure);
    document.fonts?.addEventListener('loadingdone', fit);
    return () => {
      resize.disconnect();
      document.fonts?.removeEventListener('loadingdone', fit);
    };
  }, [learnerAnswer]);

  useLayoutEffect(() => {
    const dock = dockRef.current;
    const before = revealDockHeight.current;
    revealDockHeight.current = null;
    if (
      savedReview ||
      !answerShown ||
      !dock?.animate ||
      before === null ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return;

    const after = dock.getBoundingClientRect().height;
    if (after === 0 || after === before) return;
    const animation = dock.animate(
      [
        { blockSize: `${before}px`, overflow: 'clip' },
        { blockSize: `${after}px`, overflow: 'clip' },
      ],
      { duration: DOCK_REVEAL_MS, easing: getComputedStyle(dock).getPropertyValue('--ease-standard').trim() },
    );
    dockResize.current = animation;
    animation.onfinish = () => {
      const focused = document.activeElement;
      if (focused === answerRef.current) {
        keepSideTextInView(answerRef.current);
      } else if (focused instanceof HTMLButtonElement && dock.contains(focused) && focused.matches(':focus-visible')) {
        focused.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      }
    };
    return () => {
      animation.onfinish = null;
      animation.cancel();
      dockResize.current = null;
    };
  }, [answerShown, savedReview]);

  function revealAnswer() {
    setAnswerShown(true);
    setShowingBack(true);
  }

  const revealActions = renderRevealActions?.(revealAnswer) ?? (
    <button
      type="button"
      onClick={revealAnswer}
      aria-describedby={recallHintDescription}
      className={`${indigoGlassButton} w-full pointer-coarse:active:transform-none!`}
    >
      Show answer
      <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
    </button>
  );

  return (
    <div className={`active-review-card flex flex-1 flex-col ${savedReview ? 'saved-review-card relative' : ''}`}>
      {savedReview && (
        <div ref={ratingMeasureRef} className="review-rating-measure" aria-hidden="true" inert>
          <RatingButtons onRate={() => undefined} />
        </div>
      )}
      <div className="review-card-content screen-enter">
        <div ref={frameRef} className="review-card-frame perspective-[2000px]">
          <div
            data-card-frame
            className={`grid flex-1 transform-3d transition-transform duration-(--card-flip) ease-[ease-in-out] ${showingBack ? 'rotate-y-180' : 'rotate-y-0'}`}
          >
            <CardSide
              label="Question"
              progress={`Card ${position.index + 1} of ${position.total}`}
              hidden={showingBack}
              headerAction={
                <button
                  type="button"
                  onClick={revealAnswer}
                  className={`${sideSwitch}${answerShown ? '' : ' invisible'}`}
                  aria-hidden={!answerShown}
                  inert={!answerShown}
                >
                  <Repeat2 aria-hidden="true" className="size-4 shrink-0" />
                  Back to answer
                </button>
              }
              footer={
                <div className="review-credit">
                  <p>{attributionText(publisherName)}</p>
                  {details}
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
              progress={learnerAnswer ? `Card ${position.index + 1} of ${position.total}` : undefined}
              hidden={!showingBack}
              back
              headerAction={
                <button type="button" onClick={() => setShowingBack(false)} className={sideSwitch}>
                  <Repeat2 aria-hidden="true" className="size-4 shrink-0" />
                  Back to question
                </button>
              }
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
                    <p>Reference</p>
                    <h2 ref={answerRef} tabIndex={-1} className="review-answer-text outline-none">
                      {card.answer}
                    </h2>
                  </div>
                  <div>
                    <p>Your response</p>
                    <p className="review-answer-text">{learnerAnswer}</p>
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
          if (!savedReview && !answerShown) {
            revealDockHeight.current = event.currentTarget.getBoundingClientRect().height;
          }
        }}
        onFocusCapture={() => dockResize.current?.finish()}
        className={`review-dock mt-2 empty:hidden ${answerShown && ratingControls != null ? 'review-dock-after-reveal' : ''}`}
      >
        {answerShown
          ? ratingControls != null && (
              <div className="group/reveal relative">
                <div
                  inert
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 animate-review-actions-out group-focus-within/reveal:hidden motion-reduce:hidden"
                >
                  {revealActions}
                </div>
                <div className="relative animate-review-actions-in focus-within:opacity-100!">{ratingControls}</div>
              </div>
            )
          : revealActions}
      </div>
    </div>
  );
}

const attributionText = (publisherName: string | null) =>
  publisherName === null ? 'Personal card' : `Published by ${publisherName}`;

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
      className={`review-face ${back ? 'review-back rotate-y-180' : 'review-front'}`}
    >
      <div className="review-strip">
        <p className="review-side-label">{progress ?? label}</p>
        {headerAction}
      </div>
      <section className="review-reading" aria-label={label}>
        <div className="review-copy">{children}</div>
      </section>
      {footer}
    </section>
  );
}
