import { useId, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { GraduationCap, Heart } from 'lucide-react';
import type { Climb } from '../application/climb';
import { ClimbPath } from './ClimbPath';
import { goalText } from './climbPresentation';
import { climbRowLayout, COUNT_UP_PX, nearestCard, type RowSpace } from './climbRowGeometry';
import { KeptText } from './KeptText';

const DRAG_STARTS_AFTER_PX = 6;
const GOAL_UP_PX = 9;
const HEART_DOWN_PX = 9;
const OUTLINE_HEART_PX = 18;
const SHINE_INSET_PX = 4;
const SHINE_END_PX = 6;
const SHINE_SHARE_OF_CARD = 0.09;
const NARROWEST_CARD_WITH_SHINE_PX = 14;
const EDGE_INSET_PX = 0.7;
const DARKEST_SHADE = 0.16;
const REFLECTION_SHARE_OF_GROUND = 0.8;
const ICON_SHARE_OF_EXAM_MARK = 0.7;
const CARD_STOPS = [0, 0.1, 0.55, 1];

type Layout = ReturnType<typeof climbRowLayout>;
type RowCard = Layout['cards'][number];
type Look = 'violet' | 'gold' | 'shown';

type ClimbRowProps = Readonly<{
  climb: Climb;
  today: string;
  nextMilestone: number;
  space: RowSpace;
  row: Layout;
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
  row,
  chosen,
  text,
  onChoose,
  onTap,
  onKey,
  onFocusChange,
}: ClimbRowProps) {
  const id = useId();
  const { steps, isFresh, counts } = climb;
  const { cards, outlines, floor, width, height } = row;
  const centers = cards.map(({ center }) => center);
  const latest = steps.length - 1;
  const drag = useDrag(centers, { chosen, onChoose, onTap });
  const goal = isFresh ? outlines.at(-1)! : null;
  const lookOf = (index: number): Look => {
    if (index === chosen) return 'shown';
    return index === latest ? 'gold' : 'violet';
  };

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
      aria-valuemax={steps.length}
      aria-valuenow={(chosen ?? latest) + 1}
      aria-valuetext={text}
      onKeyDown={chooseByKey}
      onFocus={() => onFocusChange(true)}
      onBlur={() => onFocusChange(false)}
      {...drag}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        height={height}
        aria-hidden="true"
        data-past={chosen !== null || undefined}
      >
        <Paints id={id} />
        <Halo card={goal ?? cards[latest]} floor={floor} fill={`url(#${id}halo)`} />
        {steps.map(({ start, exams }, index) => (
          <StandingCard
            key={start}
            id={id}
            row={row}
            card={cards[index]}
            look={lookOf(index)}
            shade={DARKEST_SHADE * (1 - index / Math.max(1, latest))}
            hasHeart={counts === 'aces' && exams.length === 0}
          />
        ))}
        {outlines.map((outline) => (
          <Outline key={outline.left} id={id} row={row} card={outline} isGoal={outline === goal} />
        ))}
        <rect className="climb-ground" y={floor} width={width} height={height - floor} />
        <Reflection id={id} row={row} card={cards[latest]} look="gold" />
        <Reflection id={id} row={row} card={chosen === null ? null : cards[chosen]} look="shown" />
        <path className="climb-floor" d={`M0 ${floor}H${width}`} />
        {steps.map(
          ({ start, exams }, index) =>
            exams.length > 0 && (
              <ExamMark
                key={start}
                place={row.examMarks.find((placed) => placed.index === index)}
                radius={row.examMarkRadius}
                isShown={index === chosen}
              />
            ),
        )}
        {steps.map(({ start }, index) => {
          const { text: count, role, x, top = 0 } = row.counts.find((placed) => placed.index === index) ?? {};
          return (
            <KeptText key={start} className="climb-count" data-role={role} text={count} x={x} y={top - COUNT_UP_PX} />
          );
        })}
        {goal && (
          <text className="climb-count" data-role="goal" x={goal.left + row.cardWidth} y={goal.top - GOAL_UP_PX}>
            {goalText(climb, nextMilestone)}
          </text>
        )}
        <ClimbPath
          id={id}
          climb={climb}
          today={today}
          space={space}
          chosen={chosen}
          centers={centers}
          goalCenter={goal?.center ?? null}
          floor={floor}
        />
      </svg>
    </div>
  );
}

function Paints({ id }: Readonly<{ id: string }>) {
  return (
    <defs>
      {(['violet', 'gold', 'shown'] as const).map((look) => (
        <linearGradient key={look} id={id + look} x2="0" y2="1">
          {CARD_STOPS.map((offset, index) => (
            <stop key={offset} offset={offset} style={{ stopColor: `var(--climb-${look}-${index + 1})` }} />
          ))}
        </linearGradient>
      ))}
      <linearGradient id={`${id}edge`} x2="0" y2="1">
        <stop className="climb-edge-top" />
        <stop offset=".35" className="climb-edge-middle" />
        <stop offset="1" className="climb-edge-bottom" />
      </linearGradient>
      {['shine', 'outline', 'goal', 'gold-reflection', 'shown-reflection', 'gold-tag', 'shown-tag'].map((name) => (
        <Fade key={name} id={id + name} name={name} />
      ))}
      <radialGradient id={`${id}halo`}>
        <stop className="climb-halo-center" />
        <stop offset="1" className="climb-halo-edge" />
      </radialGradient>
    </defs>
  );
}

function Fade({ id, name }: Readonly<{ id: string; name: string }>) {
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

function StandingCard({
  id,
  row: { cardWidth, corner, heartSize, shortestWithHeart },
  card: { left, center, top, height },
  look,
  shade,
  hasHeart,
}: Readonly<{ id: string; row: Layout; card: RowCard; look: Look; shade: number; hasHeart: boolean }>) {
  if (height === 0) return null;
  // The ground covers the round corners at the foot.
  const box = { x: left, y: top, width: cardWidth, height: height + 2 * corner, rx: corner };
  return (
    <g className="climb-stand" data-look={look}>
      <rect {...box} className="climb-paper" fill={`url(#${id}${look})`} />
      <rect {...box} className="climb-shade" opacity={look === 'violet' ? shade : 0} />
      <rect
        className="climb-shine"
        visibility={cardWidth < NARROWEST_CARD_WITH_SHINE_PX ? 'hidden' : undefined}
        x={left + SHINE_INSET_PX}
        y={top + SHINE_END_PX}
        width={Math.max(2, cardWidth * SHINE_SHARE_OF_CARD)}
        height={Math.max(0, height - 2 * SHINE_END_PX)}
        rx={2}
        fill={`url(#${id}shine)`}
      />
      <rect
        {...box}
        className="climb-edge"
        x={left + EDGE_INSET_PX}
        y={top + EDGE_INSET_PX}
        width={cardWidth - 2 * EDGE_INSET_PX}
        stroke={`url(#${id}edge)`}
      />
      {hasHeart && height > shortestWithHeart && (
        <Heart
          className="climb-heart"
          x={center - heartSize / 2}
          y={top + HEART_DOWN_PX}
          width={heartSize}
          height={heartSize}
        />
      )}
    </g>
  );
}

type ExamMarkProps = Readonly<{ place?: Layout['examMarks'][number]; radius: number; isShown: boolean }>;

/** Hidden, not removed, for the same reason as KeptText. */
function ExamMark({ place, radius, isShown }: ExamMarkProps) {
  const { x, y } = place ?? { x: 0, y: 0 };
  const iconSize = 2 * radius * ICON_SHARE_OF_EXAM_MARK;
  return (
    <g className="climb-exam-mark" data-shown={isShown || undefined} visibility={place ? undefined : 'hidden'}>
      <circle cx={x} cy={y} r={radius} />
      <GraduationCap x={x - iconSize / 2} y={y - iconSize / 2} width={iconSize} height={iconSize} />
    </g>
  );
}

type ReflectionProps = Readonly<{ id: string; row: Layout; card: RowCard | null; look: 'gold' | 'shown' }>;

function Reflection({ id, row: { floor, height, cardWidth }, card, look }: ReflectionProps) {
  return (
    <rect
      className="climb-reflection"
      data-look={look}
      visibility={card?.height ? undefined : 'hidden'}
      x={card?.left ?? 0}
      y={floor}
      width={cardWidth}
      height={(height - floor) * REFLECTION_SHARE_OF_GROUND}
      fill={`url(#${id}${look}-reflection)`}
    />
  );
}

function Outline({
  id,
  row: { cardWidth, corner, heartSize },
  card: { left, center, top, height },
  isGoal,
}: Readonly<{ id: string; row: Layout; card: RowCard; isGoal: boolean }>) {
  const size = Math.min(OUTLINE_HEART_PX, heartSize);
  return (
    <g className="climb-outline" data-goal={isGoal || undefined}>
      <rect
        x={left + EDGE_INSET_PX}
        y={top}
        width={cardWidth - 2 * EDGE_INSET_PX}
        height={height}
        rx={corner}
        fill={`url(#${id}${isGoal ? 'goal' : 'outline'})`}
      />
      <Heart className="climb-heart" x={center - size / 2} y={top + HEART_DOWN_PX} width={size} height={size} />
    </g>
  );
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
