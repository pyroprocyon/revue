import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { countText } from '../../../../shared/ui/cardCount';
import { motionDuration, prefersReducedMotion } from '../../../../shared/ui/motion';
import { aceFinish } from '../../application/aces';
import { aceCountText } from '../acePresentation';
import { ACE_STOPS, LAST_STOP } from './aceStops';
import { NextReviews } from './NextReviews';
import { Burst, FaceDownCard, followWithLight, SampleAce, StoryButton, StoryWords, variables } from './StoryParts';
import type { StoryScreenProps } from './storyScreens';
import { useCardTurn } from './useCardTurn';
import { useDealingCards } from './useDealingCards';

const GLOWS = [...new Set(ACE_STOPS.map(({ aces }) => aceFinish(aces)))];
const TITLE_CHANGES_AFTER_MS = 300;
const DRAW_THE_HAND_AFTER_MS = 1200;
const CARDS_IN_VIEW = 7;

type CollectionScreenProps = StoryScreenProps &
  Readonly<{
    screen: 'faceDown' | 'firstAce' | 'collection';
    isLeaving: boolean;
    index: number;
    setIndex: (index: number) => void;
    /** The visitor reached the last card, by hand or with the button. */
    hasSeenAll: boolean;
    setHasSeenAll: (hasSeenAll: boolean) => void;
    /** Where the first Ace was, so it becomes the first card of the hand. */
    travelsFrom?: DOMRect;
  }>;

/**
 * The first Ace turns over, then joins the hand. These three screens share their cards, so nothing new has to be drawn
 * in the middle of a move.
 */
export function CollectionScreen(props: CollectionScreenProps) {
  const { screen, isLeaving, index, setIndex, hasSeenAll, setHasSeenAll, travelsFrom, go } = props;
  const isFaceDown = screen === 'faceDown';
  const collecting = screen === 'collection';
  const { cardRef, turnOver, liesFaceDown } = useFirstAceTurn(isFaceDown, go);
  const drawsHand = useHandDrawnEarly(screen);
  const [celebrating, setCelebrating] = useState(false);
  const dealing = useDealingCards(index, showCards, collecting && !isLeaving);

  function showCards(next: number) {
    const shown = Math.min(LAST_STOP, Math.max(0, next));
    if (shown === index) return;
    setIndex(shown);
    if (shown === LAST_STOP && !hasSeenAll) {
      setHasSeenAll(true);
      setCelebrating(true);
    }
  }

  return (
    <>
      <div className="story-stage" onPointerMove={followWithLight}>
        {GLOWS.map((finish) => (
          <span
            key={finish}
            className="story-glow"
            data-glow={finish}
            data-shown={finish === aceFinish(collecting ? ACE_STOPS[index].aces : 1) || undefined}
          />
        ))}
        {!collecting && (
          <>
            <Burst waiting={liesFaceDown} />
            <div
              ref={cardRef}
              aria-hidden="true"
              className={`story-card ${liesFaceDown ? 'story-turning-ace' : 'story-won'}`}
              data-travels
              data-lit={!liesFaceDown || undefined}
            >
              <SampleAce aces={1} />
              <FaceDownCard />
            </div>
          </>
        )}
        {drawsHand && (
          <GrowingHand
            collecting={collecting}
            index={index}
            showCards={showCards}
            dealing={dealing}
            celebrating={celebrating}
            travelsFrom={travelsFrom}
          />
        )}
      </div>
      {isFaceDown && (
        <div key="faceDown" className="story-say">
          <NextReviews waiting />
          <StoryWords title="You earned a card." text="You still knew it weeks later. Turn it over." />
        </div>
      )}
      {screen === 'firstAce' && (
        <div key="firstAce" className="story-say">
          <NextReviews id="story-next-reviews" />
          <StoryWords
            title="It’s an Ace."
            text="It sits out your reviews, so there’s less to do each day. You keep the Ace, even if you forget the answer later."
            describedBy="story-next-reviews"
          />
        </div>
      )}
      {collecting && (
        <div key="collection" className="story-say">
          <StoryWords
            title={<ChangingTitle title={ACE_STOPS[index].title} />}
            text="The more you have, the rarer they look. Drag the slider to see."
            note={'At a steady pace, 100\u00a0Aces take about 6\u00a0weeks.'}
          />
        </div>
      )}
      <div className="story-actions">
        {isFaceDown && <StoryButton onClick={turnOver}>Turn it over</StoryButton>}
        {screen === 'firstAce' && <StoryButton onClick={() => go('collection')}>Collect more</StoryButton>}
        {collecting && (
          <StoryButton onClick={() => (hasSeenAll ? go('royals') : dealing.dealUpTo(LAST_STOP))}>
            {hasSeenAll ? 'Who’s next?' : 'See them all'}
          </StoryButton>
        )}
      </div>
    </>
  );
}

/**
 * Changing the words blocks the page for about 100 ms on a slow phone, so the burst starts first. It then keeps moving
 * while the words change.
 */
function useFirstAceTurn(isFaceDown: boolean, go: StoryScreenProps['go']) {
  const [hasTurned, setHasTurned] = useState(false);
  if (hasTurned && !isFaceDown) setHasTurned(false);
  const liesFaceDown = isFaceDown && !hasTurned;
  const turn = useCardTurn(liesFaceDown, () => setHasTurned(true));
  // Preact stops the wait a frame late, so the newest `go` has to see that Skip or Back was pressed meanwhile.
  const latestGo = useRef(go);
  useLayoutEffect(() => {
    latestGo.current = go;
  });
  useEffect(() => {
    if (!hasTurned) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => latestGo.current('firstAce'));
    });
    return () => cancelAnimationFrame(frame);
  }, [hasTurned, go]);
  return { ...turn, liesFaceDown };
}

/** Drawing 12 cards took up to 506 ms at 6x CPU, so the hand, now 6 cards, is drawn hidden after the burst. */
function useHandDrawnEarly(screen: CollectionScreenProps['screen']) {
  const [drawn, setDrawn] = useState(screen === 'collection');
  if (screen === 'collection' && !drawn) setDrawn(true);
  useEffect(() => {
    if (screen !== 'firstAce') return;
    const timer = setTimeout(() => setDrawn(true), DRAW_THE_HAND_AFTER_MS);
    return () => clearTimeout(timer);
  }, [screen]);
  return drawn;
}

/** Waits until the hand rests, so the title doesn't flicker while cards are dealt. */
function ChangingTitle({ title }: Readonly<{ title: string }>) {
  const [shown, setShown] = useState(title);
  useEffect(() => {
    const timer = setTimeout(() => setShown(title), TITLE_CHANGES_AFTER_MS);
    return () => clearTimeout(timer);
  }, [title]);
  return (
    <span aria-live="polite">
      <span key={shown} className="story-changing-title">
        {shown}
      </span>
    </span>
  );
}

type GrowingHandProps = Pick<CollectionScreenProps, 'index' | 'travelsFrom'> &
  Readonly<{
    collecting: boolean;
    showCards: (index: number) => void;
    dealing: ReturnType<typeof useDealingCards>;
    celebrating: boolean;
  }>;

function GrowingHand({ collecting, index, showCards, dealing, celebrating, travelsFrom }: GrowingHandProps) {
  const { stopDealing, handlers } = dealing;
  const handRef = useRef<HTMLDivElement>(null);
  useJoiningCard(handRef, index, collecting ? travelsFrom : undefined);
  useLandingCard(handRef, index);

  return (
    <div
      className="story-collection"
      data-waiting={!collecting || undefined}
      data-joined={Boolean(travelsFrom) || undefined}
    >
      {(collecting || celebrating) && <Burst everyColor waiting={!celebrating} />}
      <div ref={handRef} aria-hidden="true" className="story-hand" {...handlers}>
        {ACE_STOPS.map(({ aces }, card) => (
          <div
            key={aces}
            className="story-card"
            data-lit={card === index || undefined}
            style={placeInHand(card, index)}
          >
            <SampleAce aces={aces} />
            <span className="ace-card-shade" style={{ opacity: Math.min(Math.abs(card - index), 4) * 0.06 }} />
          </div>
        ))}
      </div>
      <div
        className="story-slider"
        data-glow={aceFinish(ACE_STOPS[index].aces)}
        style={variables({ '--at': index / LAST_STOP })}
      >
        <input
          type="range"
          min={0}
          max={LAST_STOP}
          value={index}
          aria-label="Number of Aces"
          aria-valuetext={aceCountText(ACE_STOPS[index].aces)}
          onPointerDown={stopDealing}
          onChange={(event) => {
            stopDealing();
            showCards(event.currentTarget.valueAsNumber);
          }}
        />
        <div aria-hidden="true">
          <span>1 Ace</span>
          <span>{countText(ACE_STOPS[LAST_STOP].aces)}</span>
        </div>
      </div>
    </div>
  );
}

function placeInHand(card: number, front: number) {
  const ahead = card > front;
  const behind = Math.abs(card - front);
  const fan = Math.min(front, CARDS_IN_VIEW);
  const x = ahead ? '70% * var(--dealt-from, 1)' : `${(card - front) * 9 + fan * 4.5}% * var(--hand-spread)`;
  const y = ahead ? -10 : behind * 1.3 - fan * 1.4;
  const turn = ahead ? 20 : (card - front) * 3 + fan;
  const scale = ahead ? 1.05 : 1 - behind * 0.02;
  return {
    transform: `translate(calc(${x}), ${y}%) rotate(${turn}deg) scale(${scale})`,
    opacity: ahead || behind > CARDS_IN_VIEW ? 0 : 1,
    zIndex: ACE_STOPS.length - behind,
  };
}

function useJoiningCard(handRef: RefObject<HTMLElement | null>, index: number, from?: DOMRect) {
  const front = useRef(index);
  useLayoutEffect(() => {
    front.current = index;
  }, [index]);
  useLayoutEffect(() => {
    const card = handRef.current?.firstElementChild;
    if (!from || front.current !== 0 || !card || prefersReducedMotion()) return;
    const to = card.getBoundingClientRect();
    const size = from.height / to.height;
    // The hand's cards turn around a point 120% down their height, so scaling also moves the card.
    const turnsAround = to.top + to.height * 1.2;
    const middle = turnsAround + (to.top + to.height / 2 - turnsAround) * size;
    const translate = `${from.left + from.width / 2 - to.left - to.width / 2}px ${from.top + from.height / 2 - middle}px`;
    const joining = card.animate(
      [
        { translate, scale: size },
        { translate: '0px 0px', scale: 1 },
      ],
      { duration: motionDuration('--duration-rise'), easing: 'ease-out' },
    );
    return () => joining.cancel();
  }, [handRef, from]);
}

function useLandingCard(handRef: RefObject<HTMLElement | null>, index: number) {
  const lastIndex = useRef(index);
  useLayoutEffect(() => {
    if (lastIndex.current === index) return;
    lastIndex.current = index;
    const card = handRef.current?.children[index];
    if (!card || prefersReducedMotion()) return;
    card.animate({ scale: [1.07, 1] }, { duration: motionDuration('--duration-spring'), easing: 'ease-out' });
    card
      .querySelector('.ace-card-light')
      ?.animate(
        { transform: ['translateX(-70%)', 'translateX(0)'] },
        { duration: motionDuration('--duration-sheet'), easing: 'ease-out' },
      );
  }, [handRef, index]);
}
