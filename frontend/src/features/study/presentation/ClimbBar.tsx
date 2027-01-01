import type { climbRowLayout } from './climbRowGeometry';
import { KeptText } from './KeptText';

const SHINE_LEFT_PX = 4;
const SHINE_DOWN_PX = 5;
const SHINE_ENDS_PX = 12;
const SHINE_SHARE_OF_BAR = 0.09;
const NARROWEST_BAR_WITH_SHINE_PX = 14;
const EDGE_INSET_PX = 0.7;
const NARROWEST_FLECKS_PX = 18;
/** Where each fleck stands as a share of the bar's width, how far above its top, and its size. */
const FLECKS = [
  { across: 0.08, up: 4, size: 3.6 },
  { across: 0.94, up: 5, size: 4 },
  { across: 1.08, up: 14, size: 2.8 },
  { across: -0.06, up: 13, size: 2.4 },
  { across: 1.02, up: 24, size: 2.2 },
];
const FLECKS_GONE_AT_PX = 34;

export type BarLook = 'violet' | 'gold' | 'shown';

type ClimbBarProps = Readonly<{
  id: string;
  row: ReturnType<typeof climbRowLayout>;
  index: number;
  look: BarLook;
  isToday: boolean;
  hasFlecks: boolean;
}>;

/** Safe cards as a solid bar, with the fading ones as its dashed top. */
export function ClimbBar({ id, row, index, look, isToday, hasFlecks }: ClimbBarProps) {
  const { barWidth, corner } = row;
  const { left, safeTop, safeHeight, fadingTop, fadingHeight } = row.bars[index];
  const { inside, above } = row.counts[index];
  const safeCorner = fadingHeight > 0 ? 0 : corner;
  const edge = { left: left + EDGE_INSET_PX, width: barWidth - 2 * EDGE_INSET_PX };
  return (
    <g className="climb-stand" data-look={look} data-today={isToday || undefined}>
      {safeHeight > 0 && (
        <>
          <path
            className="climb-safe"
            d={barPath({ left, top: safeTop, width: barWidth, height: safeHeight }, safeCorner)}
            fill={`url(#${id}${look})`}
          />
          {barWidth >= NARROWEST_BAR_WITH_SHINE_PX && (
            <rect
              className="climb-shine"
              x={left + SHINE_LEFT_PX}
              y={safeTop + SHINE_DOWN_PX}
              width={Math.max(2, barWidth * SHINE_SHARE_OF_BAR)}
              height={Math.max(0, safeHeight - SHINE_ENDS_PX)}
              rx={2}
            />
          )}
          <path
            className="climb-edge"
            d={barPath({ ...edge, top: safeTop + EDGE_INSET_PX, height: safeHeight }, safeCorner)}
          />
        </>
      )}
      {fadingHeight > 0 && (
        <path
          className="climb-fading"
          d={barPath({ ...edge, top: fadingTop, height: fadingHeight }, corner)}
          fill={`url(#${id}fading)`}
        />
      )}
      {hasFlecks && <Flecks left={left} top={fadingTop} width={Math.max(barWidth, NARROWEST_FLECKS_PX)} />}
      <KeptText className="climb-safe-count" text={inside?.text} x={inside?.x} y={inside?.y} fontSize={inside?.size} />
      <KeptText
        className="climb-above-count"
        data-fading={fadingHeight > 0 || undefined}
        text={above?.text}
        x={above?.x}
        y={above?.y}
        fontSize={above?.size}
      />
    </g>
  );
}

type Box = Readonly<{ left: number; top: number; width: number; height: number }>;

/** Round at the top and square at the foot. */
function barPath({ left, top, width, height }: Box, corner: number) {
  const round = Math.min(corner, height);
  return [
    `M${left} ${top + height}`,
    `V${top + round}`,
    `q0 ${-round} ${round} ${-round}`,
    `h${width - 2 * round}`,
    `q${round} 0 ${round} ${round}`,
    `V${top + height}z`,
  ].join('');
}

/** Small pieces that leave the bar, as if its top were blowing away. */
function Flecks({ left, top, width }: Readonly<{ left: number; top: number; width: number }>) {
  return (
    <g className="climb-flecks">
      {FLECKS.map(({ across, up, size }) => (
        <rect
          key={across}
          x={left + width * across - size / 2}
          y={top - up}
          width={size}
          height={size}
          rx={size / 4}
          opacity={1 - up / FLECKS_GONE_AT_PX}
        />
      ))}
    </g>
  );
}
