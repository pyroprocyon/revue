import type { Climb } from '../application/climb';
import { rowNames, stepTagText } from './climbPresentation';
import { insideRow, isWideRow, textScale, type RowSpace } from './climbRowGeometry';

const LETTER_PX = 6.7;
const TAG_LETTER_PX = 7.2;
const TAG_SIDES_PX = 24;
const GAP_PX = 6;

type Span = Readonly<{ from: number; to: number }>;
type Label = Readonly<{ start: string; text: string; x: number }>;

function lineOf({ width }: RowSpace) {
  const taken: Span[] = [];
  return {
    place({ from, to }: Span) {
      const isInside = from >= GAP_PX && to <= width - GAP_PX;
      const isFree = taken.every((other) => to + GAP_PX <= other.from || from - GAP_PX >= other.to);
      if (isInside && isFree) taken.push({ from, to });
      return isInside && isFree;
    },
  };
}

function isMonday(date: string) {
  return new Date(date).getUTCDay() === 1;
}

/**
 * The line under the path. The tag of the shown date matters most, then today and the first date. A wide row also names
 * the dates between. On a phone, a week and a year name them where they fit.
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
  line.place({ from: tag.center - tagWidth / 2, to: tag.center + tagWidth / 2 });

  const names = rowNames(climb, today);
  const placeDate = (index: number): Label[] => {
    const text = names[index];
    const width = widthOf(text);
    const center = insideRow(centers[index], width, space);
    return line.place({ from: center - width / 2, to: center + width / 2 })
      ? [{ start: steps[index].start, text, x: center }]
      : [];
  };
  const todayName = chosen === null ? [] : placeDate(latest);
  const firstDate = latest > 0 ? placeDate(0) : [];

  const isNamed = (index: number) => {
    if (range === 'month') return isWide && isMonday(steps[index].start);
    return (isWide || range !== 'all') && names.indexOf(names[index]) === index;
  };
  const datesBetween = [...names.keys()].slice(1, latest).flatMap((index) => (isNamed(index) ? placeDate(index) : []));
  return { tag, dates: [...todayName, ...firstDate, ...datesBetween] };
}
