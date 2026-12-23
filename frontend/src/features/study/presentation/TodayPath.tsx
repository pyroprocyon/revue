import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from 'react';
import { CalendarDays, Check, ChevronRight, Flag, Plus } from 'lucide-react';
import { cardNoun, countText } from '../../../shared/ui/cardCount';
import { useMediaQuery } from '../../../shared/ui/useMediaQuery';
import type { Exam } from '../application/exams';
import type { StudyDay } from '../application/reviews';
import type { ExamEntry } from './ExamCountdown';
import { daysLeftText, sameDayNamesText, sameDayText, savedExamDayText } from './examPresentation';
import { nextReviewText } from './reviewPresentation';
import { pathGeometry, type PathLayout, type PathSpace } from './todayPathGeometry';
import { watchSizes } from '../../../shared/ui/watchSizes';

const STUDY_WINDOW_DAYS = 30;
const LISTED_DAYS = 7;
const LARGEST_SHOWN_COUNT = 9999;
const SMALLEST_GUTTER_PX = 20;
const TWO_LINE_LABEL_PX = 48;
const STUDIED_DAY = 'M-11 0a11 11 0 1 0 22 0a11 11 0 1 0-22 0zM-4.6 0l3.3 3.5l5.9-6.6';
const MISSED_DAY = 'M-10 0a10 10 0 1 0 20 0a10 10 0 1 0-20 0z';

type ExamAhead = { exam: Exam; sameDay: readonly Exam[]; today: string };

export type TodayPathProps = Readonly<{
  days: readonly StudyDay[];
  dueCards: number;
  largeText: boolean;
  examsLoading?: boolean;
  exam?: ExamAhead;
  entry?: ExamEntry;
  examButton?: Ref<HTMLButtonElement>;
}>;

export function TodayPath({
  days,
  dueCards,
  largeText,
  examsLoading = false,
  exam,
  entry,
  examButton,
}: TodayPathProps) {
  const studiedCount = days.filter((day) => day.studied).length;
  const studiedToday = days.at(-1)?.studied ?? false;
  const layout = usePathLayout();
  const { scene, space } = useSceneSpace();
  const showsFlag = exam !== undefined || (entry !== undefined && !largeText);
  const reservedSpace = examsLoading && !largeText ? { ...space, examHeight: TWO_LINE_LABEL_PX } : space;
  const path = pathGeometry(reservedSpace, {
    layout,
    shortScreen: useMediaQuery('(width < 64rem) and (height < 38.75rem)'),
    days: studiedCount > 0 ? days : [],
    cardsAreDue: dueCards > 0,
    hasDestination: showsFlag || examsLoading,
    daysLeft: exam?.exam.daysLeft ?? null,
  });
  const caption = markerCaption(dueCards, studiedToday);
  return (
    <>
      <section
        ref={scene}
        aria-label="Study days and next exam"
        className="today-path"
        data-large-text={largeText || undefined}
        data-nothing-due={dueCards === 0 || undefined}
        style={{ minHeight: path.height }}
      >
        <span className="today-path-space" />
        <PathDrawing width={space.width} path={path} showsDays={!largeText} addsExam={!exam} />
        {entry && !largeText && (
          <button
            ref={examButton}
            type="button"
            aria-haspopup="dialog"
            className="today-path-exam pressable"
            data-countdown-leads={path.exam.countdownLeads || undefined}
            style={
              {
                ...path.exam.place,
                '--today-flag-size': `${path.flagSize}px`,
                '--today-exam-reach': `${path.exam.reach}px`,
                '--today-flag-from-exam-x': `${path.exam.flagFromExam.x}px`,
                '--today-flag-from-exam-y': `${path.exam.flagFromExam.y}px`,
                '--today-exam-text-width': `${space.examTextWidth}px`,
              } as CSSProperties
            }
            onClick={entry.onOpen}
          >
            <ExamLabel exam={exam} entry={entry} namesSameDay={path.exam.hasRoomForNames} />
          </button>
        )}
        {studiedCount > 0 && !largeText && (
          <p className="today-path-studied grid" style={path.studied}>
            <StudiedDays count={studiedCount} />
          </p>
        )}
        <TodayMarker at={path.marker} size={path.markerSize} dueCards={dueCards} studiedToday={studiedToday} />
        {!largeText && (
          <p className="today-path-caption" style={{ left: path.caption.x, top: path.caption.y }}>
            {dueCards > 0 && <span className="sr-only">{countText(dueCards)} </span>}
            {caption}
          </p>
        )}
        {showsFlag && path.flag && (
          <span
            className="today-path-flag"
            aria-hidden="true"
            style={{ left: path.flag.x, top: path.flag.y, width: path.flagSize, height: path.flagSize }}
          >
            <DestinationIcon hasExam={exam !== undefined} opens={entry?.opens} />
          </span>
        )}
        {studiedCount > 0 && <RecentDays days={days.slice(-LISTED_DAYS)} />}
      </section>
      {largeText && (
        <p className="today-path-due text-center font-bold">
          {dueCards > 0 && `${countText(dueCards)} `}
          {caption}
        </p>
      )}
      {largeText && studiedCount > 0 && (
        <p className="order-1 grid text-center">
          <StudiedDays count={studiedCount} />
        </p>
      )}
    </>
  );
}

function markerCaption(dueCards: number, studiedToday: boolean) {
  if (dueCards > 0) return `${cardNoun(dueCards)} due today`;
  return studiedToday ? 'Studied today' : 'No cards due today';
}

function StudiedDays({ count }: Readonly<{ count: number }>) {
  return (
    <>
      <b>
        {count} {count === 1 ? 'day' : 'days'} studied
      </b>
      <span>in the past {STUDY_WINDOW_DAYS} days</span>
    </>
  );
}

function DestinationIcon({ hasExam, opens }: Readonly<{ hasExam: boolean; opens?: ExamEntry['opens'] }>) {
  if (hasExam) return <Flag />;
  return opens === 'list' ? <CalendarDays /> : <Plus />;
}

function ExamLabel({
  exam: ahead,
  entry,
  namesSameDay,
}: Readonly<{ exam?: ExamAhead; entry: ExamEntry; namesSameDay: boolean }>) {
  if (!ahead) {
    return (
      <>
        <b>
          {entry.title}
          <ChevronRight aria-hidden="true" className="size-5" />
        </b>
        <span>
          <span className="today-path-exam-text">{entry.detail}</span>
        </span>
      </>
    );
  }
  const { exam, sameDay, today } = ahead;
  return (
    <>
      <b>
        {daysLeftText(exam.daysLeft)}
        <ChevronRight aria-hidden="true" className="size-5" />
      </b>
      <span>
        <span className="today-path-exam-text">
          {exam.daysLeft > 0 && `${savedExamDayText(exam.date, today)} · `}
          {exam.name}
          {sameDay.length > 0 && ' '}
          {sameDay.length > 0 && namesSameDay && <br />}
          {sameDay.length > 0 && (namesSameDay ? sameDayNamesText(sameDay) : sameDayText(sameDay))}
        </span>
      </span>
    </>
  );
}

function RecentDays({ days }: Readonly<{ days: readonly StudyDay[] }>) {
  return (
    <ol aria-label="Recent study days" className="sr-only">
      {days.map((day) => (
        <li key={day.date}>
          {nextReviewText(day.date)}, {day.studied ? 'studied' : 'no reviews'}
        </li>
      ))}
    </ol>
  );
}

function TodayMarker({
  at,
  size,
  dueCards,
  studiedToday,
}: Readonly<{ at: { x: number; y: number }; size: number; dueCards: number; studiedToday: boolean }>) {
  const count = dueCards > LARGEST_SHOWN_COUNT ? `${countText(LARGEST_SHOWN_COUNT)}+` : countText(dueCards);
  const nothingDue = studiedToday ? 'done' : 'rest';
  const state = dueCards > 0 ? 'due' : nothingDue;
  const face = `${state} ${count} ${studiedToday}`;
  const [firstFace] = useState(face);
  return (
    <span
      className="today-marker"
      aria-hidden="true"
      style={{ left: at.x, top: at.y, '--today-marker-size': `${size}px` } as CSSProperties}
    >
      <span
        key={face}
        className="today-marker-face"
        data-state={state}
        data-digits={count.length > 3 ? count.length : undefined}
        data-changed={face !== firstFace || undefined}
      >
        {state === 'due' && count}
        {state === 'done' && <Check strokeWidth={3} />}
        {state === 'due' && studiedToday && (
          <span className="today-marker-badge">
            <Check strokeWidth={3} />
          </span>
        )}
      </span>
    </span>
  );
}

function PathDrawing({
  width,
  path,
  showsDays,
  addsExam,
}: Readonly<{
  width: number;
  path: ReturnType<typeof pathGeometry>;
  showsDays: boolean;
  addsExam: boolean;
}>) {
  const id = useId();
  const { hills, height } = path;
  const canvas = { viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', 'aria-hidden': true };
  return (
    <>
      <svg {...canvas} className="today-path-drawing today-hills">
        <defs>
          <linearGradient id={`${id}far`}>
            <stop stopColor="var(--today-hill-violet)" stopOpacity="0" />
            <stop offset="1" stopColor="var(--today-hill-pink)" stopOpacity=".4" />
          </linearGradient>
          <linearGradient id={`${id}middle`} x2="1" y2="1">
            <stop stopColor="var(--today-hill-blue)" stopOpacity=".5" />
            <stop offset="1" stopColor="var(--today-hill-blue)" stopOpacity=".1" />
          </linearGradient>
          <linearGradient id={`${id}near`} y1="1" x2="1" y2="0">
            <stop stopColor="var(--logo-indigo-start)" stopOpacity=".35" />
            <stop offset="1" stopColor="var(--today-hill-violet)" stopOpacity=".85" />
          </linearGradient>
        </defs>
        <path d={hills.far} fill={`url(#${id}far)`} opacity=".55" />
        <path d={hills.middle} fill={`url(#${id}middle)`} />
        <path d={hills.near} fill={`url(#${id}near)`} />
      </svg>
      <svg {...canvas} className="today-path-drawing">
        {path.walked && <path className="today-walked" d={path.walked} />}
        {path.ahead && <path className="today-ahead" data-adds-exam={addsExam || undefined} d={path.ahead} />}
        {showsDays &&
          path.pastDays.map(({ date, studied, x, y }) => (
            <path
              key={date}
              className="today-past-day"
              data-studied={studied || undefined}
              transform={`translate(${x} ${y})`}
              d={studied ? STUDIED_DAY : MISSED_DAY}
            />
          ))}
        {showsDays &&
          path.dayDots.map(({ x, y }) => <circle key={x} className="today-day-ahead" cx={x} cy={y} r="4.5" />)}
      </svg>
    </>
  );
}

function usePathLayout(): PathLayout {
  const desktop = useMediaQuery('(width >= 64rem)');
  const tablet = useMediaQuery('(width >= 40rem)');
  if (desktop) return 'desktop';
  return tablet ? 'tablet' : 'phone';
}

const unmeasured: PathSpace = {
  width: 0,
  height: 0,
  gutter: 0,
  examHeight: 0,
  examTextWidth: 0,
  studiedWidth: 0,
  studiedHeight: 0,
  captionWidth: 0,
  captionHeight: 0,
};

/** Today usually reopens at the same size, so starting from the last one draws it once instead of twice. */
let lastSpace = unmeasured;

/** Measures again after every render, because new words can change how a label wraps. */
function useSceneSpace() {
  const scene = useRef<HTMLElement>(null);
  const [space, setSpace] = useState(lastSpace);
  useLayoutEffect(() => {
    const element = scene.current;
    if (!element) return;
    const measure = () => {
      const next = measureScene(element);
      lastSpace = next;
      setSpace((current) => (isSameSpace(current, next) ? current : next));
    };
    measure();
    return watchSizes([element, ...labels(element)], measure);
  });
  return { scene, space };
}

const labels = (scene: HTMLElement) =>
  scene.querySelectorAll('.today-path-space, .today-path-exam, .today-path-studied, .today-path-caption');

function measureScene(scene: HTMLElement): PathSpace {
  const box = (selector: string) => scene.querySelector<HTMLElement>(selector);
  const free = box('.today-path-space');
  const studied = box('.today-path-studied');
  const caption = box('.today-path-caption');
  return {
    width: scene.clientWidth,
    height: free?.offsetHeight ?? 0,
    gutter: Math.max(SMALLEST_GUTTER_PX, free?.offsetLeft ?? 0),
    examHeight: box('.today-path-exam')?.offsetHeight ?? 0,
    examTextWidth: Math.max(
      box('.today-path-exam > b')?.offsetWidth ?? 0,
      box('.today-path-exam-text')?.offsetWidth ?? 0,
    ),
    studiedWidth: studied?.offsetWidth ?? 0,
    studiedHeight: studied?.offsetHeight ?? 0,
    captionWidth: caption?.offsetWidth ?? 0,
    captionHeight: caption?.offsetHeight ?? 0,
  };
}

function isSameSpace(one: PathSpace, other: PathSpace) {
  return (Object.keys(one) as (keyof PathSpace)[]).every((key) => one[key] === other[key]);
}
