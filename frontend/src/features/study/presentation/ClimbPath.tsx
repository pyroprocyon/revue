import { Heart } from 'lucide-react';
import type { Climb } from '../application/climb';
import { placePathLabels } from './climbPathLabels';
import { textScale, type climbRowLayout, type RowSpace } from './climbRowGeometry';
import { KeptText } from './KeptText';

const DOT_RADIUS = 3.4;
const RING_RADIUS = 9.5;
const RING_CENTER_RADIUS = 5;
const PAST_RING_PX = 14;
const ACE_MARK_RADIUS = 8;
const SHOWN_ACE_MARK_RADIUS = 10;
const HEART_SHARE_OF_ACE_MARK = 0.575;
const HEART_DOWN_PX = 0.4;
const LINE_DOWN_PX = 29;
const TAG_HEIGHT_PX = 25;
const TAG_SHADOW_DOWN_PX = 2;
const BASELINE_DOWN_PX = 4.4;

type ClimbPathProps = Readonly<{
  id: string;
  climb: Climb;
  today: string;
  space: RowSpace;
  chosen: number | null;
  row: ReturnType<typeof climbRowLayout>;
}>;

/** The dates as a path along the foot of the bars. Ace milestones are places on it, and the first one waits ahead. */
export function ClimbPath({ id, climb, today, space, chosen, row: { bars, floor, firstAceAhead } }: ClimbPathProps) {
  const centers = bars.map(({ center }) => center);
  const labels = placePathLabels(climb, { today, chosen, centers, space });
  const { tag } = labels;
  const scale = textScale(space);
  const latest = centers.length - 1;
  const shown = chosen ?? latest;
  const paint = `url(#${id}${chosen === null ? 'gold' : 'shown'}-tag)`;
  const line = floor + LINE_DOWN_PX * scale;
  const baseline = line + BASELINE_DOWN_PX * scale;
  const tagBox = {
    x: tag.center - tag.width / 2,
    width: tag.width,
    height: TAG_HEIGHT_PX * scale,
    rx: (TAG_HEIGHT_PX * scale) / 2,
  };
  const tagTop = line - tagBox.height / 2;
  return (
    <g className="climb-path">
      {firstAceAhead !== null && (
        <path
          className="climb-path-ahead"
          d={`M${centers[latest] + PAST_RING_PX} ${floor}H${firstAceAhead - PAST_RING_PX}`}
        />
      )}
      <path className="climb-path-later" d={`M${centers[shown]} ${floor}H${centers[latest]}`} />
      <path className="climb-path-climbed" d={`M${centers[0]} ${floor}H${centers[shown]}`} />
      {centers.map((center, index) => (
        <circle
          key={climb.bars[index].start}
          className="climb-dot"
          data-later={index > shown || undefined}
          cx={center}
          cy={floor}
          r={DOT_RADIUS}
        />
      ))}
      <circle className="climb-ring" cx={centers[shown]} cy={floor} r={RING_RADIUS} />
      <circle cx={centers[shown]} cy={floor} r={RING_CENTER_RADIUS} fill={paint} />
      {climb.bars.map(
        ({ start, milestone }, index) =>
          milestone && (
            <AceMark
              key={start}
              x={centers[index]}
              y={floor}
              radius={index === shown ? SHOWN_ACE_MARK_RADIUS : ACE_MARK_RADIUS}
            />
          ),
      )}
      {firstAceAhead !== null && <AceMark x={firstAceAhead} y={floor} radius={ACE_MARK_RADIUS} isAhead />}
      <KeptText className="climb-first-ace" y={baseline} {...labels.firstAceAhead} />
      {climb.bars.map(({ start }) => (
        <KeptText key={start} className="climb-axis" y={baseline} {...labelOf(labels.dates, start)} />
      ))}
      <rect {...tagBox} className="climb-tag-shadow" y={tagTop + TAG_SHADOW_DOWN_PX} />
      <rect {...tagBox} y={tagTop} fill={paint} />
      <text className="climb-tag" x={tag.center} y={baseline}>
        {tag.text}
      </text>
    </g>
  );
}

function AceMark({ x, y, radius, isAhead }: Readonly<{ x: number; y: number; radius: number; isAhead?: boolean }>) {
  const size = 2 * radius * HEART_SHARE_OF_ACE_MARK;
  return (
    <g className="climb-ace-mark" data-ahead={isAhead}>
      <circle cx={x} cy={y} r={radius} />
      <Heart x={x - size / 2} y={y - size / 2 + HEART_DOWN_PX} width={size} height={size} />
    </g>
  );
}

function labelOf(labels: ReturnType<typeof placePathLabels>['dates'], barStart: string) {
  const { text, x } = labels.find(({ start }) => start === barStart) ?? {};
  return { text, x };
}
