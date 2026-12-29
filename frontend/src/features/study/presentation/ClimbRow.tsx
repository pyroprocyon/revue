import { useId, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { Flag, Heart, Undo2 } from 'lucide-react';
import type { Climb } from '../application/climb';
import { goalText } from './climbPresentation';
import { climbRowLayout, insideRow, nearestCard, placeRowNames, type RowSpace } from './climbRowGeometry';

const DRAG_STARTS_AFTER_PX = 6;
const PICTURE_SHARE_OF_CARD = 0.58;
const LARGEST_PICTURE_PX = 20;
const COUNT_UP_PX = 7;
const DOT_RADIUS = 2.5;
const DOT_UP_PX = 5;
const BADGE_RADIUS = 10;
const BADGE_ICON_PX = 12;
const BADGE_UP_PX = 14;
const NEXT_BADGE_UP_PX = 24;
const ROOM_FOR_A_BADGE_PX = 42;
const REFLECTION_PX = 26;
/** Room above the row for the cards of a new learner. */
const CLIP_ABOVE_PX = 140;

type Layout = ReturnType<typeof climbRowLayout>;
type RowCard = Pick<Layout['cards'][number], 'left' | 'center' | 'top' | 'height'>;

type ClimbRowProps = Readonly<{
  climb: Climb;
  today: string;
  nextMilestone: number;
  space: RowSpace;
  /** Null while the card shows where the learner is now. */
  chosen: number | null;
  /** What a screen reader says for the shown card. */
  text: string;
  onChoose: (index: number | null) => void;
  onTap: (index: number) => void;
  onKey: (key: string) => boolean;
  onFocusChange: (hasFocus: boolean) => void;
}>;

/** The cards as a drawing that a tap, a drag or the arrow keys move through. */
export function ClimbRow({
  climb,
  today,
  nextMilestone,
  space,
  chosen,
  text,
  onChoose,
  onTap,
  onKey,
  onFocusChange,
}: ClimbRowProps) {
  const id = useId();
  const { steps, isFresh, counts } = climb;
  const row = climbRowLayout(climb, chosen, space);
  const centers = row.cards.map(({ center }) => center);
  const latest = steps.length - 1;
  const drag = useDrag(centers, { chosen, onChoose, onTap });
  const latestCard = row.cards[latest];

  function chooseByKey(event: KeyboardEvent) {
    const isBrowserShortcut = event.altKey || event.ctrlKey || event.metaKey;
    if (!isBrowserShortcut && onKey(event.key)) event.preventDefault();
  }

  return (
    <div
      className="climb-plot"
      tabIndex={0}
      role="slider"
      aria-label="Look back"
      aria-valuemin={1}
      aria-valuemax={steps.length + 1}
      aria-valuenow={(chosen ?? steps.length) + 1}
      aria-valuetext={text}
      onKeyDown={chooseByKey}
      onFocus={() => onFocusChange(true)}
      onBlur={() => onFocusChange(false)}
      {...drag}
    >
      <svg viewBox={`0 0 ${row.width} ${row.height}`} height={row.height} aria-hidden="true">
        <defs>
          {(['violet', 'gold', 'shown'] as const).map((name) => (
            <CardPaint key={name} id={id + name} name={name} />
          ))}
          <Fade id={`${id}outline`} name="outline" />
          <Fade id={`${id}goal`} name="goal" />
          <Fade id={`${id}reflection`} name="reflection" />
          <Fade id={`${id}gold-reflection`} name="gold-reflection" />
          <radialGradient id={`${id}halo`}>
            <stop className="climb-halo-center" />
            <stop offset="1" className="climb-halo-edge" />
          </radialGradient>
          <clipPath id={`${id}floor`}>
            <rect y={-CLIP_ABOVE_PX} width={row.width} height={row.floor + CLIP_ABOVE_PX} />
          </clipPath>
          <clipPath id={`${id}latest`}>
            <rect
              x={latestCard.left}
              y={latestCard.top}
              width={row.cardWidth}
              height={latestCard.height}
              rx={row.corner}
            />
          </clipPath>
        </defs>
        <Halo card={isFresh ? row.outlines.at(-1)! : latestCard} floor={row.floor} fill={`url(#${id}halo)`} />
        <g clipPath={`url(#${id}floor)`}>
          {steps.map((step, index) => (
            <StandingCard
              key={step.start}
              id={id}
              row={row}
              card={row.cards[index]}
              look={cardLook(index, chosen, latest)}
              isAway={step.isAway}
              isAce={counts === 'aces'}
              hasBadge={step.exams.length > 0 || step.daysAwayBefore !== null}
            />
          ))}
          {row.outlines.map((outline, index) => (
            <Outline key={outline.left} id={id} row={row} card={outline} isGoal={index === row.outlines.length - 1} />
          ))}
        </g>
        <path className="climb-floor" d={`M0 ${row.floor}H${row.width}`} />
        <rect className="climb-ground" y={row.floor} width={row.width} height={row.height - row.floor} />
        {steps.map(
          ({ start, total }, index) =>
            total > 0 && (
              <rect
                key={start}
                x={row.cards[index].left}
                y={row.floor + 1}
                width={row.cardWidth}
                height={REFLECTION_PX}
                fill={`url(#${id}${index === latest ? 'gold-reflection' : 'reflection'})`}
              />
            ),
        )}
        {steps.map((step, index) => (
          <Badges key={step.start} step={step} center={centers[index]} floor={row.floor} isChosen={index === chosen} />
        ))}
        {steps.map(({ start }, index) => {
          const { center, top, count } = row.cards[index];
          const isMain = index === chosen || index === latest;
          return (
            count && (
              <text
                key={start}
                className="climb-count"
                data-main={isMain || undefined}
                x={insideRow(center, count.length, space)}
                y={top - COUNT_UP_PX}
              >
                {count}
              </text>
            )
          );
        })}
        {isFresh && <Goal card={row.outlines.at(-1)!} text={goalText(climb, nextMilestone)} space={space} />}
        {placeRowNames(climb, today, centers, space).map(({ name, center }) => (
          <text key={name} className="climb-axis" x={center} y={row.nameLine}>
            {name}
          </text>
        ))}
      </svg>
    </div>
  );
}

function cardLook(index: number, chosen: number | null, latest: number) {
  if (index === chosen) return 'shown';
  return index === latest ? 'gold' : 'violet';
}

function CardPaint({ id, name }: Readonly<{ id: string; name: 'violet' | 'gold' | 'shown' }>) {
  const paint = (step: number) => ({ stopColor: `var(--climb-${name}-${step})` });
  return (
    <linearGradient id={id} x2=".35" y2="1">
      <stop style={paint(1)} />
      <stop offset=".4" style={paint(2)} />
      <stop offset="1" style={paint(3)} />
    </linearGradient>
  );
}

function Fade({ id, name }: Readonly<{ id: string; name: 'outline' | 'goal' | 'reflection' | 'gold-reflection' }>) {
  return (
    <linearGradient id={id} x2="0" y2="1">
      <stop style={{ stopColor: `var(--climb-${name})` }} />
      <stop offset="1" style={{ stopColor: `var(--climb-${name}-end)` }} />
    </linearGradient>
  );
}

function Halo({ card, floor, fill }: Readonly<{ card: RowCard; floor: number; fill: string }>) {
  const { center, height } = card;
  return (
    <ellipse
      className="climb-halo"
      cx={center}
      cy={floor - height * 0.6}
      rx={height * 0.7}
      ry={height * 0.8}
      fill={fill}
    />
  );
}

function pictureSize(cardWidth: number) {
  return Math.min(cardWidth * PICTURE_SHARE_OF_CARD, LARGEST_PICTURE_PX);
}

function CardHeart({ center, top, cardWidth }: Readonly<{ center: number; top: number; cardWidth: number }>) {
  const size = pictureSize(cardWidth);
  return <Heart className="climb-picture" x={center - size / 2} y={top + size * 0.45} width={size} height={size} />;
}

function StandingCard({
  id,
  row: { cardWidth, corner, floor },
  card: { left, center, top, height },
  look,
  isAway,
  isAce,
  hasBadge,
}: Readonly<{
  id: string;
  row: Layout;
  card: RowCard;
  look: 'violet' | 'gold' | 'shown';
  isAway: boolean;
  isAce: boolean;
  hasBadge: boolean;
}>) {
  if (height === 0) return <circle className="climb-dot" cx={center} cy={floor - DOT_UP_PX} r={DOT_RADIUS} />;
  const box = { x: left, y: top, width: cardWidth, height: height + 2 * corner, rx: corner };
  const roomForPicture = pictureSize(cardWidth) + (hasBadge ? ROOM_FOR_A_BADGE_PX : corner * 1.5);
  const isPlainAway = isAway && look === 'violet';
  return (
    <g className="climb-stand" data-look={look} data-away={isPlainAway || undefined}>
      <rect {...box} className="climb-paper" fill={`url(#${id}${look})`} />
      {look === 'gold' && (
        <path
          className="climb-light"
          clipPath={`url(#${id}latest)`}
          d={`M${left} ${top + height * 0.62}l${cardWidth} ${-height * 0.26}v${height * 0.16}l${-cardWidth} ${height * 0.26}z`}
        />
      )}
      <rect {...box} className="climb-edge" x={left + 0.6} y={top + 0.6} width={cardWidth - 1.2} />
      {isAce && height > roomForPicture && !isPlainAway && (
        <CardHeart center={center} top={top} cardWidth={cardWidth} />
      )}
    </g>
  );
}

function Outline({
  id,
  row: { cardWidth, corner },
  card: { left, center, top, height },
  isGoal,
}: Readonly<{ id: string; row: Layout; card: RowCard; isGoal: boolean }>) {
  return (
    <g className="climb-outline" data-goal={isGoal || undefined}>
      <rect
        x={left + 0.6}
        y={top}
        width={cardWidth - 1.2}
        height={height + 2 * corner}
        rx={corner}
        fill={`url(#${id}${isGoal ? 'goal' : 'outline'})`}
      />
      {isGoal && <CardHeart center={center} top={top} cardWidth={cardWidth} />}
    </g>
  );
}

function Goal({ card, text, space }: Readonly<{ card: RowCard; text: string; space: RowSpace }>) {
  return (
    <text
      className="climb-count"
      data-goal
      x={insideRow(card.center, text.length + 1, space)}
      y={card.top - COUNT_UP_PX - 2}
    >
      {text}
    </text>
  );
}

function Badges({
  step: { exams, daysAwayBefore },
  center,
  floor,
  isChosen,
}: Readonly<{ step: Climb['steps'][number]; center: number; floor: number; isChosen: boolean }>) {
  const hasExam = exams.length > 0;
  const badges = [
    ...(hasExam ? [{ kind: 'exam', Icon: Flag, up: BADGE_UP_PX }] : []),
    ...(daysAwayBefore === null
      ? []
      : [{ kind: 'return', Icon: Undo2, up: BADGE_UP_PX + (hasExam ? NEXT_BADGE_UP_PX : 0) }]),
  ];
  return badges.map(({ kind, Icon, up }) => (
    <g
      key={kind}
      className="climb-badge"
      data-kind={kind}
      data-chosen={isChosen || undefined}
      transform={`translate(${center} ${floor - up})`}
    >
      <circle r={BADGE_RADIUS} />
      <Icon x={-BADGE_ICON_PX / 2} y={-BADGE_ICON_PX / 2} width={BADGE_ICON_PX} height={BADGE_ICON_PX} />
    </g>
  ));
}

function useDrag(
  centers: readonly number[],
  { chosen, onChoose, onTap }: Pick<ClimbRowProps, 'chosen' | 'onChoose' | 'onTap'>,
) {
  const press = useRef<{ x: number; chosen: number | null; moved: boolean } | null>(null);

  function cardAt({ clientX, currentTarget }: PointerEvent<HTMLElement>) {
    return nearestCard(centers, clientX - currentTarget.getBoundingClientRect().left);
  }

  return {
    onPointerDown({ button, clientX }: PointerEvent<HTMLElement>) {
      if (button === 0) press.current = { x: clientX, chosen, moved: false };
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      // A mouse let go outside the row before the drag started sends no pointerup here.
      if (event.buttons === 0) press.current = null;
      const pressed = press.current;
      if (!pressed) return;
      if (!pressed.moved) {
        if (Math.abs(event.clientX - pressed.x) < DRAG_STARTS_AFTER_PX) return;
        pressed.moved = true;
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      const card = cardAt(event);
      if (card !== chosen) onChoose(card);
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      if (press.current && !press.current.moved) onTap(cardAt(event));
      press.current = null;
    },
    onPointerCancel() {
      if (press.current?.moved) onChoose(press.current.chosen);
      press.current = null;
    },
  };
}
