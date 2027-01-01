import { useId, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { GraduationCap } from 'lucide-react';
import type { Climb } from '../application/climb';
import { ClimbBar, type BarLook } from './ClimbBar';
import { ClimbPath } from './ClimbPath';
import { nearestBar, type climbRowLayout, type RowSpace } from './climbRowGeometry';

const DRAG_STARTS_AFTER_PX = 6;
const ICON_SHARE_OF_EXAM_MARK = 0.7;
const BAR_STOPS = [0, 0.1, 0.55, 1];

type Layout = ReturnType<typeof climbRowLayout>;

type ClimbRowProps = Readonly<{
  climb: Climb;
  today: string;
  space: RowSpace;
  row: Layout;
  /** Null while the card shows where the learner is now. */
  chosen: number | null;
  /** What a screen reader says for the shown bar. */
  text: string;
  onChoose: (index: number | null) => void;
  onTap: (index: number) => void;
  onKey: (key: string) => boolean;
  onFocusChange: (hasFocus: boolean) => void;
}>;

/** The bars as a drawing that a tap, a drag or the arrow keys move through. */
export function ClimbRow({
  climb,
  today,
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
  const { bars, ready } = climb;
  const { floor, width, height } = row;
  const latest = bars.length - 1;
  const centers = row.bars.map(({ center }) => center);
  const drag = useDrag(centers, { chosen, onChoose, onTap });
  const lookOf = (index: number): BarLook => {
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
      aria-valuemax={bars.length}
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
        data-ready={ready > 0 || undefined}
      >
        <Paints id={id} />
        <Halo center={centers[latest]} reach={row.reach} floor={floor} fill={`url(#${id}halo)`} />
        <rect className="climb-ground" y={floor} width={width} height={height - floor} />
        {bars.map(({ start }, index) => (
          <ClimbBar
            key={start}
            id={id}
            row={row}
            index={index}
            look={lookOf(index)}
            isToday={index === latest}
            hasFlecks={index === latest && ready > 0}
          />
        ))}
        <path className="climb-floor" d={`M0 ${floor}H${width}`} />
        {bars.map(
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
        <ClimbPath id={id} climb={climb} today={today} space={space} chosen={chosen} row={row} />
      </svg>
    </div>
  );
}

function Paints({ id }: Readonly<{ id: string }>) {
  return (
    <defs>
      {(['violet', 'gold', 'shown'] as const).map((look) => (
        <linearGradient key={look} id={id + look} x2="0" y2="1">
          {BAR_STOPS.map((offset, index) => (
            <stop key={offset} offset={offset} style={{ stopColor: `var(--climb-${look}-${index + 1})` }} />
          ))}
        </linearGradient>
      ))}
      {['fading', 'gold-tag', 'shown-tag'].map((name) => (
        <linearGradient key={name} id={id + name} x2="0" y2="1">
          <stop style={{ stopColor: `var(--climb-${name})` }} />
          <stop offset="1" style={{ stopColor: `var(--climb-${name}-end)` }} />
        </linearGradient>
      ))}
      <radialGradient id={`${id}halo`}>
        <stop className="climb-halo-center" />
        <stop offset="1" className="climb-halo-edge" />
      </radialGradient>
    </defs>
  );
}

type HaloProps = Readonly<{ center: number; reach: number; floor: number; fill: string }>;

function Halo({ center, reach, floor, fill }: HaloProps) {
  return (
    <ellipse
      className="climb-halo"
      cx={center}
      cy={floor - reach * 0.55}
      rx={reach * 0.65}
      ry={reach * 0.75}
      fill={fill}
    />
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

function useDrag(
  centers: readonly number[],
  { chosen, onChoose, onTap }: Pick<ClimbRowProps, 'chosen' | 'onChoose' | 'onTap'>,
) {
  const press = useRef<{ x: number; chosen: number | null; moved: boolean } | null>(null);

  function barAt({ clientX, currentTarget }: PointerEvent<HTMLElement>) {
    return nearestBar(centers, clientX - currentTarget.getBoundingClientRect().left);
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
      const bar = barAt(event);
      if (bar !== chosen) onChoose(bar);
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      if (press.current && !press.current.moved) onTap(barAt(event));
      press.current = null;
    },
    onPointerCancel() {
      if (press.current?.moved) onChoose(press.current.chosen);
      press.current = null;
    },
  };
}
