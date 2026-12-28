import { Check, RotateCcw, type LucideIcon } from 'lucide-react';
import { memo, useId, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { indigoGlassButton, neutralGlassOutlineButton, pairedButton } from '../../../../shared/ui/buttonStyles';
import { prefersReducedMotion } from '../../../../shared/ui/motion';
import { useFocusOnMount } from '../../../../shared/ui/useFocusOnMount';
import { AceCard } from '../AceCard';
import { CardBack } from '../CardBack';
import { RATINGS } from '../ratings';
import { HeartMark } from '../RevueHeart';

const LIGHT_TRAVEL_PERCENT = 90;

type Variables = CSSProperties & Record<`--${string}`, string | number>;

export function variables(values: Record<`--${string}`, string | number>): Variables {
  return values;
}

export const SampleAce = memo(AceCard);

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

export function StoryButton({
  onClick,
  showsCheck = false,
  children,
}: StoryButtonProps & Readonly<{ showsCheck?: boolean }>) {
  return (
    <button type="button" className={indigoGlassButton} onClick={onClick}>
      {showsCheck && <AnswerIcon icon={Check} />}
      {children}
    </button>
  );
}

const ANSWERS = {
  missed: { icon: RotateCcw, paletteClass: RATINGS.again.paletteClass },
  known: { icon: Check, paletteClass: RATINGS.easy.paletteClass },
};

/** The two answers look equally welcome, so neither is the indigo main button. */
export function AnswerButton({
  answer,
  onClick,
  children,
}: StoryButtonProps & Readonly<{ answer: keyof typeof ANSWERS }>) {
  const { icon, paletteClass } = ANSWERS[answer];
  return (
    <button
      type="button"
      className={`story-answer ${neutralGlassOutlineButton} ${pairedButton} ${paletteClass}`}
      onClick={onClick}
    >
      <AnswerIcon icon={icon} />
      {children}
    </button>
  );
}

function AnswerIcon({ icon: Icon }: Readonly<{ icon: LucideIcon }>) {
  return (
    <span className="story-answer-icon">
      <Icon aria-hidden="true" size={16} />
    </span>
  );
}

const RAYS = 18;
/** Wide and thin rays take turns, so they look like light and not like a wheel. */
const RAY_SHAPES = [ray(9), ray(4)];

function ray(degrees: number) {
  const angle = (degrees * Math.PI) / 360;
  const x = (50 * Math.sin(angle)).toFixed(3);
  const y = (-50 * Math.cos(angle)).toFixed(3);
  return `M0 0L-${x} ${y}A50 50 0 0 1 ${x} ${y}Z`;
}

function Rays() {
  const id = useId();
  return (
    <svg viewBox="-50 -50 100 100" aria-hidden="true" className="story-rays">
      <radialGradient id={id} gradientUnits="userSpaceOnUse" cx="0" cy="0" r="50">
        <stop offset=".12" stopColor="currentColor" />
        <stop offset=".5" stopColor="currentColor" stopOpacity=".4" />
        <stop offset=".9" stopColor="currentColor" stopOpacity="0" />
      </radialGradient>
      {Array.from({ length: RAYS }, (_, index) => (
        <path
          key={index}
          d={RAY_SHAPES[index % RAY_SHAPES.length]}
          transform={`rotate(${(index * 360) / RAYS})`}
          fill={`url(#${id})`}
        />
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
