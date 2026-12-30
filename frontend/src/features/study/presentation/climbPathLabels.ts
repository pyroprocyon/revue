import type { Climb } from '../application/climb';
import { rowNames, stepTagText } from './climbPresentation';
import { insideRow, isWideRow, textScale, type RowSpace } from './climbRowGeometry';

const LETTER_PX = 6.7;
const TAG_LETTER_PX = 7.2;
const TAG_SIDES_PX = 24;
const EXAM_MARK_RADIUS_PX = 10;
const GAP_PX = 6;
const MARK_GAP_PX = 3;
const EXAM_NAME_GAP_PX = 5;
const LONGEST_EXAM_NAME = 24;

type Span = Readonly<{ from: number; to: number }>;
type Label = Readonly<{ start: string; text: string; x: number; textAnchor: 'start' | 'middle' | 'end' }>;

function lineOf({ width }: RowSpace) {
  const taken: Span[] = [];
  return {
    place({ from, to }: Span, gap: number) {
      const isInside = from >= GAP_PX && to <= width - GAP_PX;
      const isFree = taken.every((other) => to + gap <= other.from || from - gap >= other.to);
      if (isInside && isFree) taken.push({ from, to });
      return isInside && isFree;
    },
  };
}

function isMonday(date: string) {
  return new Date(date).getUTCDay() === 1;
}

function shortExamName(exams: Climb['steps'][number]['exams']) {
  const [{ name }] = exams;
  const short = name.length > LONGEST_EXAM_NAME ? `${name.slice(0, LONGEST_EXAM_NAME - 2).trimEnd()}…` : name;
  return exams.length > 1 ? `${short} +${exams.length - 1}` : short;
}

/**
 * The line under the path. The tag of the shown date matters most, then today and the exams. A wide row also names the
 * exams and the dates between. On a phone, a week and a year name the dates between where they fit.
 */
export function placePathLabels(
  climb: Climb,
  {
    today,
    chosen,
    centers,
    space,
  }: Readonly<{ today: string; chosen: number | null; centers: readonly number[]; space: RowSpace }>,
) {
  const { steps, range } = climb;
  const latest = steps.length - 1;
  const shown = chosen ?? latest;
  const isWide = isWideRow(space);
  const scale = textScale(space);
  const widthOf = (text: string) => text.length * LETTER_PX * scale;
  const line = lineOf(space);

  const tagText = chosen === null ? 'Today' : stepTagText(steps[chosen], climb);
  const tagWidth = (tagText.length * TAG_LETTER_PX + TAG_SIDES_PX) * scale;
  const tag = { text: tagText, width: tagWidth, center: insideRow(centers[shown], tagWidth, space) };
  const tagSpan = { from: tag.center - tagWidth / 2, to: tag.center + tagWidth / 2 };
  line.place(tagSpan, 0);

  const names = rowNames(climb, today);
  const placeDate = (index: number): Label[] => {
    const text = names[index];
    const width = widthOf(text);
    const center = insideRow(centers[index], width, space);
    return line.place({ from: center - width / 2, to: center + width / 2 }, GAP_PX)
      ? [{ start: steps[index].start, text, x: center, textAnchor: 'middle' }]
      : [];
  };
  const todayName = chosen === null ? [] : placeDate(latest);

  const markRadius = EXAM_MARK_RADIUS_PX * scale;
  const besideTag = (center: number) => {
    const reach = markRadius + MARK_GAP_PX + 1;
    if (center + reach <= tagSpan.from || center - reach >= tagSpan.to) return center;
    return center < centers[shown] ? tagSpan.from - reach : tagSpan.to + reach;
  };
  const exams = steps.flatMap(({ start, exams: ownExams }, index) => {
    if (ownExams.length === 0 || index === shown) return [];
    const center = besideTag(centers[index]);
    const isPlaced = line.place({ from: center - markRadius, to: center + markRadius }, MARK_GAP_PX);
    return isPlaced ? [{ start, center, name: shortExamName(ownExams) }] : [];
  });
  const firstDate = latest > 0 ? placeDate(0) : [];

  const placeExamName = ({ start, center, name }: (typeof exams)[number]): Label[] => {
    const gap = markRadius + EXAM_NAME_GAP_PX;
    const width = widthOf(name);
    if (line.place({ from: center + gap, to: center + gap + width }, EXAM_NAME_GAP_PX))
      return [{ start, text: name, x: center + gap, textAnchor: 'start' }];
    if (line.place({ from: center - gap - width, to: center - gap }, EXAM_NAME_GAP_PX))
      return [{ start, text: name, x: center - gap, textAnchor: 'end' }];
    return [];
  };
  const isNamed = (index: number) => {
    if (range === 'month') return isWide && isMonday(steps[index].start);
    return (isWide || range !== 'all') && names.indexOf(names[index]) === index;
  };
  const datesBetween = [...names.keys()].slice(1, latest).flatMap((index) => (isNamed(index) ? placeDate(index) : []));
  return {
    tag,
    markRadius,
    exams,
    examNames: isWide ? exams.flatMap(placeExamName) : [],
    dates: [...todayName, ...firstDate, ...datesBetween],
  };
}
