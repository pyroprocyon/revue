import { memo, useId, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { indigoGlassButton, secondaryButton } from '../../../../shared/ui/buttonStyles';
import { prefersReducedMotion } from '../../../../shared/ui/motion';
import { useFocusOnMount } from '../../../../shared/ui/useFocusOnMount';
import { AceCard } from '../AceCard';
import { CardBack } from '../CardBack';
import { HeartMark } from '../RevueHeart';

const LIGHT_TRAVEL_PERCENT = 90;

type Variables = CSSProperties & Record<`--${string}`, string | number>;

export function variables(values: Record<`--${string}`, string | number>): Variables {
  return values;
}

export const SampleAce = memo(function SampleAce({ aces }: Readonly<{ aces: number }>) {
  return <AceCard aces={aces} note="Sample" />;
});

export const FaceDownCard = memo(function FaceDownCard() {
  return (
    <span className="story-face first-ace-back face-down-card">
      <CardBack />
    </span>
  );
});

export function followWithLight({ currentTarget: stage, clientX }: PointerEvent<HTMLElement>) {
  if (prefersReducedMotion()) return;
  const { left, width } = stage.getBoundingClientRect();
  const shift = (((clientX - left) / width - 0.5) * LIGHT_TRAVEL_PERCENT).toFixed(1);
  for (const light of stage.querySelectorAll<HTMLElement>('[data-lit] .ace-card-light'))
    light.style.translate = `${shift}% 0`;
}

type StoryWordsProps = Readonly<{
  title: ReactNode;
  text: string;
  note?: string;
  /** The id of what comes before the title on the page, so a screen reader reads it too. */
  describedBy?: string;
}>;

/** Focus moves to each new title, so a screen reader reads the new screen first. */
export function StoryWords({ title, text, note, describedBy }: StoryWordsProps) {
  const headingFocus = useFocusOnMount<HTMLHeadingElement>();
  return (
    <div className="story-words">
      <h1 {...headingFocus} aria-describedby={describedBy} className="public-page-title">
        {title}
      </h1>
      <p className="story-text">{text}</p>
      {note && <p className="story-note">{note}</p>}
    </div>
  );
}

type StoryButtonProps = Readonly<{ onClick: () => void; children: ReactNode }>;

export function StoryButton({ onClick, children }: StoryButtonProps) {
  return (
    <button type="button" className={indigoGlassButton} onClick={onClick}>
      {children}
    </button>
  );
}

export function QuietStoryButton({ onClick, children }: StoryButtonProps) {
  return (
    <button type="button" className={secondaryButton} onClick={onClick}>
      {children}
    </button>
  );
}

const RAYS = 18;
const RAY_DEGREES = 7;
const RAY = `M0 0L0 -50A50 50 0 0 1 ${(50 * Math.sin((RAY_DEGREES * Math.PI) / 180)).toFixed(3)} ${(-50 * Math.cos((RAY_DEGREES * Math.PI) / 180)).toFixed(3)}Z`;

function Rays() {
  const id = useId();
  return (
    <svg viewBox="-50 -50 100 100" aria-hidden="true" className="story-rays">
      <radialGradient id={id} gradientUnits="userSpaceOnUse" cx="0" cy="0" r="50">
        <stop offset=".12" stopColor="currentColor" />
        <stop offset=".82" stopColor="currentColor" stopOpacity="0" />
      </radialGradient>
      {Array.from({ length: RAYS }, (_, index) => (
        <path key={index} d={RAY} transform={`rotate(${(index * 360) / RAYS})`} fill={`url(#${id})`} />
      ))}
    </svg>
  );
}

const HEARTS = 28;
const BURST_COLORS = 5;

/** Hearts fly out from behind the card in rings of uneven size, so the burst doesn't look like a wheel. */
function flyingHeart(index: number) {
  const angle = (index / HEARTS) * 2 * Math.PI + (index % 3) * 0.2;
  const distance = 9.5 + ((index * 7) % 5) * 2.1;
  return variables({
    '--fly-x': `${(Math.cos(angle) * distance).toFixed(1)}rem`,
    '--fly-y': `${(Math.sin(angle) * distance + 1).toFixed(1)}rem`,
    '--fly-turn': `${(index * 67) % 360}deg`,
    '--fly-size': 0.6 + ((index * 5) % 4) * 0.2,
    '--fly-order': index % 4,
    '--fly-color': `var(--burst-${(index % BURST_COLORS) + 1})`,
  });
}

type BurstProps = Readonly<{
  everyColor?: boolean;
  /** Drawn but not shown, so it can start at once. */
  waiting?: boolean;
}>;

export function Burst({ everyColor = false, waiting = false }: BurstProps) {
  return (
    <div
      aria-hidden="true"
      className="story-burst"
      data-every-color={everyColor || undefined}
      data-waiting={waiting || undefined}
    >
      <BurstParts />
    </div>
  );
}

const BurstParts = memo(function BurstParts() {
  return (
    <>
      <Rays />
      <span className="story-ring" />
      {Array.from({ length: HEARTS }, (_, index) => (
        <span key={index} className="story-flying-heart" style={flyingHeart(index)}>
          <HeartMark className="block" />
        </span>
      ))}
    </>
  );
});
