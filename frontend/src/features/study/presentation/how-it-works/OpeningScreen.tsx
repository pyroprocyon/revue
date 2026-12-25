import type { PointerEvent } from 'react';
import { prefersReducedMotion } from '../../../../shared/ui/motion';
import { SampleAce, StoryButton, StoryWords, variables } from './StoryParts';
import type { StoryScreenProps } from './storyScreens';

const FAN = [1, 100, 500, 1000, 2500];
const MIDDLE = 2;
const FRONT = FAN.length - 1;

export function OpeningScreen({ go }: StoryScreenProps) {
  return (
    <>
      <div className="story-stage">
        <div
          aria-hidden="true"
          className="story-fan"
          onPointerMove={liftAndLight}
          onPointerDown={liftAndLight}
          onPointerLeave={rest}
        >
          {FAN.map((aces, index) => (
            <div key={aces} className="story-card" style={variables({ '--place': index - MIDDLE, '--order': index })}>
              <SampleAce aces={aces} />
            </div>
          ))}
        </div>
      </div>
      <div className="story-say">
        <StoryWords title="How rare can you go?" text="Remember what you study, and it turns into cards like these." />
      </div>
      <div className="story-actions">
        <StoryButton onClick={() => go('question')}>Try one</StoryButton>
      </div>
    </>
  );
}

/** Lifts the card under the pointer. A card shows only the strip that the next one leaves open, but the front card shows whole. */
function liftAndLight({ currentTarget: fan, clientX }: PointerEvent<HTMLElement>) {
  if (prefersReducedMotion()) return;
  const cards = cardsOf(fan);
  const [firstCenter, frontCenter] = [cards[0], cards[FRONT]].map((card) => {
    const { left, width } = card.getBoundingClientRect();
    return left + width / 2;
  });
  const step = (frontCenter - firstCenter) / FRONT;
  for (const light of lightsOf(fan))
    light.style.setProperty('--light-place', ((clientX - firstCenter) / step - MIDDLE).toFixed(2));
  const firstLeft = firstCenter - cards[0].offsetWidth / 2;
  const under = Math.min(FRONT, Math.max(0, (clientX - firstLeft) / step - 0.5));
  cards.forEach((card, index) => {
    const lift = Math.max(0, 1 - Math.abs(index - under));
    card.style.translate = `0 ${(-1.25 * lift).toFixed(2)}rem`;
  });
}

function rest({ currentTarget: fan }: PointerEvent<HTMLElement>) {
  for (const card of cardsOf(fan)) card.style.translate = '';
  for (const light of lightsOf(fan)) light.style.removeProperty('--light-place');
}

function lightsOf(fan: HTMLElement) {
  return fan.querySelectorAll<HTMLElement>('.ace-card-light');
}

function cardsOf(fan: HTMLElement) {
  return [...fan.children] as HTMLElement[];
}
