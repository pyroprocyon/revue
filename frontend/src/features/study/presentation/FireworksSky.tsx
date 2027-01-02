import { useMemo, type AnimationEventHandler, type CSSProperties } from 'react';
import { showOfDay, type Firework } from './fireworkShapes';
import { LAKE_WIDTH, drawLake } from './lakeShapes';
import { useMediaQuery } from '../../../shared/ui/useMediaQuery';

const BURST_VIEW_BOX = '-60 -60 120 120';
const SHELL_GAP_MS = 125;
const RIPPLE_CUT_BARS = [
  [2, 1.5],
  [5, 1.8],
  [9, 2],
  [13.4, 2.3],
  [18.2, 2.5],
  [23.4, 2.7],
  [29, 3],
  [35, 3.1],
  [41.4, 3.2],
  [48, 3.2],
  [55, 3],
]
  .flatMap(([y, height]) => [y, -y].map((center) => `M-60 ${center - height / 2}h120v${height}h-120Z`))
  .join('');

let drawnLake: ReturnType<typeof drawLake> | undefined;

/** Draws on first use, because most visits to Today end before the day's reviews do. */
const lakeDrawing = () => (drawnLake ??= drawLake());

type FireworksSkyProps = Readonly<{
  day: number;
  playing: boolean;
  onAnimationEnd: AnimationEventHandler<HTMLElement>;
}>;

export function FireworksSky({ day, playing, onAnimationEnd }: FireworksSkyProps) {
  const lake = lakeDrawing();
  const hasRoomForAll = useMediaQuery('(width >= 30rem)');
  const { fireworks, finale } = useMemo(() => showOfDay(day, hasRoomForAll), [day, hasRoomForAll]);
  return (
    <div
      className="fireworks-sky"
      aria-hidden="true"
      data-playing={playing || undefined}
      onAnimationEnd={onAnimationEnd}
    >
      <div className="lake-air">
        <svg className="lake-wide lake-stars" viewBox={`0 0 ${LAKE_WIDTH} 120`}>
          <path d={lake.stars.faint} fill="var(--lake-faint-stars)" opacity=".62" />
          <path d={lake.stars.bright} fill="var(--oc-white)" />
        </svg>
        {playing && (
          <div className="firework-part lake-glow" style={{ ...placeOf(finale), color: finale.inks.main.light }} />
        )}
        {fireworks.map((firework) => (
          <Burst key={firework.kind} firework={firework} playing={playing} />
        ))}
        <svg className="lake-wide lake-shore" viewBox={`0 0 ${LAKE_WIDTH} 32`}>
          <path d={lake.farShore} fill="var(--lake-far-trees)" />
          <path d={lake.cabinLights} fill="var(--lake-cabin-lights)" />
        </svg>
      </div>
      <div className="lake-water">
        {fireworks.map((firework) => (
          <Reflection key={firework.kind} firework={firework} />
        ))}
        <svg className="lake-wide lake-ripples" viewBox={`0 0 ${LAKE_WIDTH} 44`}>
          <rect width={LAKE_WIDTH} height="1.1" fill="var(--lake-shoreline)" opacity=".5" />
          <path d={lake.cabinReflections} fill="var(--lake-cabin-lights)" opacity=".42" />
          <path d={lake.ripples} fill="var(--oc-white)" opacity=".13" />
        </svg>
      </div>
      {['left', 'right'].map((side) => (
        <svg key={side} className="lake-pines" data-side={side} viewBox="0 0 84 104" fill="var(--lake-near-trees)">
          <path d={lake.nearPines} />
          <path d="M0 80C26 78 52 81 82 88C56 92 24 93 0 93Z" />
          <path d="M0 91C24 92 50 91 74 89C54 97 22 103 0 104Z" opacity=".45" />
        </svg>
      ))}
    </div>
  );
}

const turned = ({ tilt, mirrored }: Firework) => `rotate(${tilt})${mirrored ? ' scale(-1 1)' : ''}`;

const placeOf = ({ left, top, size, delayMs }: Firework) =>
  ({
    left: `${left}%`,
    '--firework-size': size,
    '--firework-climb': (100 - top) / 100,
    '--firework-delay': `${delayMs}ms`,
  }) as CSSProperties;

function Burst({ firework, playing }: Readonly<{ firework: Firework; playing: boolean }>) {
  const { kind, inks, top, shells } = firework;
  const { main } = inks;
  const haloId = `firework-${kind}-halo`;
  return (
    <div className="firework" style={{ ...placeOf(firework), top: `${top}%`, color: main.body }}>
      <svg className="firework-part firework-halo" aria-hidden="true" viewBox={BURST_VIEW_BOX}>
        <radialGradient id={haloId}>
          <stop stopColor={main.core} stopOpacity=".95" />
          <stop offset=".07" stopColor={main.core} stopOpacity=".6" />
          <stop offset=".2" stopColor={main.light} stopOpacity=".42" />
          <stop offset=".45" stopColor={main.light} stopOpacity=".2" />
          <stop offset="1" stopColor={main.light} stopOpacity="0" />
        </radialGradient>
        <circle r="60" fill={`url(#${haloId})`} />
      </svg>
      {playing && <span className="firework-part firework-rocket" />}
      {shells.map(({ id, streaks, tips, reach, ink }, index) => {
        const { core, body, tip } = inks[ink];
        return (
          <svg
            key={id}
            className="firework-part firework-shell"
            aria-hidden="true"
            viewBox={BURST_VIEW_BOX}
            style={{ '--shell-delay': `${index * SHELL_GAP_MS}ms` } as CSSProperties}
          >
            <radialGradient id={`${id}-ink`} gradientUnits="userSpaceOnUse" cx="0" cy="0" r={reach}>
              <stop stopColor={core} stopOpacity="0" />
              <stop offset=".3" stopColor={core} stopOpacity=".65" />
              <stop offset=".68" stopColor={body} stopOpacity=".95" />
              <stop offset="1" stopColor={tip} />
            </radialGradient>
            <g transform={turned(firework)}>
              <path d={streaks} fill={`url(#${id}-ink)`} />
              <path d={tips} fill={`color-mix(in srgb, ${tip} 45%, var(--oc-white))`} />
            </g>
          </svg>
        );
      })}
      <svg className="firework-part firework-embers" aria-hidden="true" viewBox={BURST_VIEW_BOX}>
        <g transform={turned(firework)}>
          <path d={shells.map(({ emberDots }) => emberDots).join('')} fill={main.tip} opacity=".8" />
          <path d={shells.map(({ glints }) => glints).join('')} fill="var(--oc-white)" />
        </g>
      </svg>
      {playing && <span className="firework-part firework-flash" />}
    </div>
  );
}

function Reflection({ firework }: Readonly<{ firework: Firework }>) {
  const { kind, inks, shells } = firework;
  const glowId = `firework-${kind}-glow`;
  const maskId = `firework-${kind}-ripples`;
  return (
    <svg
      className="firework-part firework-reflection"
      aria-hidden="true"
      viewBox={BURST_VIEW_BOX}
      preserveAspectRatio="none"
      style={placeOf(firework)}
    >
      <radialGradient id={glowId}>
        <stop stopColor={inks.main.light} stopOpacity=".7" />
        <stop offset="1" stopColor={inks.main.light} stopOpacity="0" />
      </radialGradient>
      <mask id={maskId} maskUnits="userSpaceOnUse" x="-60" y="-60" width="120" height="120">
        <path d={RIPPLE_CUT_BARS} fill="var(--oc-white)" />
      </mask>
      <g mask={`url(#${maskId})`}>
        <circle r="60" fill={`url(#${glowId})`} />
        <g transform={`scale(1 -1) ${turned(firework)}`}>
          {shells.map(({ id, streaks, tips, ink }) => [
            <path key={`${id}-streaks`} d={streaks} fill={inks[ink].body} />,
            <path key={`${id}-tips`} d={tips} fill={inks[ink].tip} />,
          ])}
        </g>
      </g>
    </svg>
  );
}
