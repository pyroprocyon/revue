import { GraduationCap } from 'lucide-react';
import type { Climb } from '../application/climb';
import { placePathLabels } from './climbPathLabels';
import { textScale, type RowSpace } from './climbRowGeometry';
import { KeptText } from './KeptText';

const DOT_RADIUS = 3.4;
const DAY_DOT_RADIUS = 2;
const RING_RADIUS = 9.5;
const RING_CENTER_RADIUS = 5;
const PAST_RING_PX = 14;
const LINE_DOWN_PX = 29;
const TAG_HEIGHT_PX = 25;
const TAG_SHADOW_DOWN_PX = 2;
const BASELINE_DOWN_PX = 4.4;
const ICON_SHARE_OF_MARK = 0.7;

type ClimbPathProps = Readonly<{
  id: string;
  climb: Climb;
  today: string;
  space: RowSpace;
  chosen: number | null;
  centers: readonly number[];
  /** Null once the learner has no outlines ahead. */
  goalCenter: number | null;
  floor: number;
}>;

export function ClimbPath({ id, climb, today, space, chosen, centers, goalCenter, floor }: ClimbPathProps) {
  const { tag, markRadius, exams, examNames, dates } = placePathLabels(climb, { today, chosen, centers, space });
  const scale = textScale(space);
  const latest = centers.length - 1;
  const shown = chosen ?? latest;
  const paint = `url(#${id}${chosen === null ? 'gold' : 'shown'}-tag)`;
  const line = floor + LINE_DOWN_PX * scale;
  const baseline = line + BASELINE_DOWN_PX * scale;
  const stepsWithExams = climb.steps.filter((step) => step.exams.length > 0);
  const tagBox = {
    x: tag.center - tag.width / 2,
    width: tag.width,
    height: TAG_HEIGHT_PX * scale,
    rx: (TAG_HEIGHT_PX * scale) / 2,
  };
  const tagTop = line - tagBox.height / 2;
  return (
    <g className="climb-path">
      {goalCenter !== null && (
        <path className="climb-path-ahead" d={`M${centers[latest] + PAST_RING_PX} ${floor}H${goalCenter}`} />
      )}
      <path className="climb-path-later" d={`M${centers[shown]} ${floor}H${centers[latest]}`} />
      <path className="climb-path-climbed" d={`M${centers[0]} ${floor}H${centers[shown]}`} />
      {centers.map((center, index) => (
        <circle
          key={climb.steps[index].start}
          className="climb-dot"
          data-later={index > shown || undefined}
          cx={center}
          cy={floor}
          r={climb.range === 'month' ? DAY_DOT_RADIUS : DOT_RADIUS}
        />
      ))}
      <circle className="climb-ring" cx={centers[shown]} cy={floor} r={RING_RADIUS} />
      <circle cx={centers[shown]} cy={floor} r={RING_CENTER_RADIUS} fill={paint} />
      {climb.steps.map(({ start }) => (
        <KeptText key={start} className="climb-axis" y={baseline} {...labelOf(dates, start)} />
      ))}
      {stepsWithExams.map(({ start }) => (
        <ExamMark
          key={start}
          center={exams.find((exam) => exam.start === start)?.center ?? null}
          line={line}
          radius={markRadius}
        />
      ))}
      {stepsWithExams.map(({ start }) => (
        <KeptText key={start} className="climb-axis" data-exam y={baseline} {...labelOf(examNames, start)} />
      ))}
      <rect {...tagBox} className="climb-tag-shadow" y={tagTop + TAG_SHADOW_DOWN_PX} />
      <rect {...tagBox} y={tagTop} fill={paint} />
      <text className="climb-tag" x={tag.center} y={baseline}>
        {tag.text}
      </text>
    </g>
  );
}

function labelOf(labels: ReturnType<typeof placePathLabels>['dates'], stepStart: string) {
  const { text, x, textAnchor } = labels.find(({ start }) => start === stepStart) ?? {};
  return { text, x, textAnchor };
}

/** Hidden, not removed, for the same reason as KeptText. */
function ExamMark({ center, line, radius }: Readonly<{ center: number | null; line: number; radius: number }>) {
  const x = center ?? 0;
  const iconSize = 2 * radius * ICON_SHARE_OF_MARK;
  return (
    <g className="climb-exam-mark" visibility={center === null ? 'hidden' : undefined}>
      <circle cx={x} cy={line} r={radius} />
      <GraduationCap x={x - iconSize / 2} y={line - iconSize / 2} width={iconSize} height={iconSize} />
    </g>
  );
}
