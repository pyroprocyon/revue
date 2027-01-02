import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from 'react';
import { CalendarDays, Check, ChevronRight, Flag, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { YOUR_CLIMB_PATH } from '../../../shared/navigation/paths';
import { cardNoun, countText, NON_BREAKING_SPACE } from '../../../shared/ui/cardCount';
import { useMediaQuery } from '../../../shared/ui/useMediaQuery';
import type { Exam } from '../application/exams';
import type { StudyDay } from '../application/reviews';
import { dayCardScene, type DayHour } from './dayCardScene';
import type { ExamEntry } from './ExamCountdown';
import { daysLeftText, sameDayNamesText, sameDayText, savedExamDayText } from './examPresentation';
import { nextReviewText } from './reviewPresentation';
import { rememberSunrise, sunriseWasShown } from './shownSunrise';
import { pathGeometry, type PathLayout, type PathSpace } from './todayPathGeometry';
import { TodayGlow, TodayRays, TodaySky } from './TodaySky';
import { useEntranceMotion } from './useEntranceMotion';
import { watchSizes } from '../../../shared/ui/watchSizes';

const LISTED_DAYS = 7;
const LARGEST_SHOWN_COUNT = 9999;
const SMALLEST_GUTTER_PX = 16;
const MOON_RADIUS = 33;
const LONGEST_WAIT_FOR_EXAMS_MS = 1000;
const STUDIED_DAY = 'M-11 0a11 11 0 1 0 22 0a11 11 0 1 0-22 0zM-4.6 0l3.3 3.5l5.9-6.6';
const MISSED_DAY = 'M-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0z';

type ExamAhead = { exam: Exam; sameDay: readonly Exam[]; today: string };

export type TodayPathProps = Readonly<{
  username: string;
  /** The day card that a review today wins. An older server doesn't send it. */
  day: number | null;
  days: readonly StudyDay[];
  dueCards: number;
  newCards: number;
  /** True while any new card can still start today, also one outside the tests that `newCards` counts. */
  newCardsLeft: boolean;
  hasRoomBelow: boolean;
  uncounted?: boolean;
  countFailed?: boolean;
  largeText: boolean;
  examsLoading?: boolean;
  exam?: ExamAhead;
  entry?: ExamEntry;
  examButton?: Ref<HTMLButtonElement>;
  /** How many of the nearest test's cards were reviewed. Empty words hold the line's place until the count arrives. */
  reviewed?: string;
  /** Called when a finger, the pointer or the keyboard reaches the link to Wins. */
  preloadWins?: () => void;
}>;

export function TodayPath({
  username,
  day,
  days,
  dueCards,
  newCards,
  newCardsLeft,
  hasRoomBelow,
  uncounted = false,
  countFailed = false,
  largeText,
  examsLoading = false,
  exam,
  entry,
  examButton,
  reviewed,
  preloadWins,
}: TodayPathProps) {
  const hasStudied = days.some((day) => day.studied);
  const studiedToday = days.at(-1)?.studied ?? false;
  const cards = dueCards > 0 || studiedToday ? dueCards : newCards;
  const dayScene = dayCardScene(day ?? 1);
  const { hour } = dayScene;
  const { rising, endSunrise } = useSunrise(username, day, studiedToday, examsLoading);
  const layout = usePathLayout();
  const { scene, space } = useSceneSpace();
  const showsFlag = exam !== undefined || (entry !== undefined && !largeText);
  const roomy = useMediaQuery('(width >= 40rem) and (height >= 42rem)');
  const path = pathGeometry(space, {
    layout,
    shortScreen: useMediaQuery('(width < 64rem) and (height < 38.75rem)'),
    roomy,
    days: hasStudied ? days : [],
    cardsAreDue: cards > 0 || uncounted,
    hasDestination: showsFlag || examsLoading,
    daysLeft: exam?.exam.daysLeft ?? null,
  });
  const caption = uncounted
    ? uncountedCaption(countFailed)
    : markerCaption({ dueCards, cards, studiedToday, newCardsLeft });
  const countBefore = cards > 0 && !uncounted ? `${countText(cards)} ` : '';
  return (
    <>
      <section
        ref={scene}
        aria-label="Study days and next exam"
        className={`today-path ${hasRoomBelow ? 'today-room-below' : ''}`}
        data-large-text={largeText || undefined}
        data-sunrise={rising}
        data-hour={hour.id}
        data-light={hour.light}
        style={{ minHeight: path.height, ...moonFace(hour) }}
        onAnimationEnd={endSunrise}
      >
        <span className="today-path-space" />
        <TodaySky scene={dayScene} width={space.width} path={path} />
        <TodayGlow light={hour.light} path={path} />
        <PathDrawing width={space.width} path={path} showsDays={!largeText} addsExam={!exam} />
        {day !== null && !largeText && (
          <DayLabel
            day={day}
            skyName={hour.name}
            hasClimb={day > 1 || studiedToday}
            place={path.dayLabel}
            preloadWins={preloadWins}
          />
        )}
        {examsLoading && !entry && !largeText && <span className="today-path-exam-space" />}
        {entry && !largeText && (
          <button
            ref={examButton}
            type="button"
            aria-haspopup="dialog"
            className="today-path-exam pressable"
            data-countdown={exam !== undefined || undefined}
            style={
              {
                ...path.exam.place,
                maxWidth: path.exam.maxWidth,
                '--today-exam-flag-top': `${path.exam.flagTop}px`,
                '--today-exam-flag-size': `${path.flagSize}px`,
                '--today-exam-text-width': `${space.examTextWidth}px`,
              } as CSSProperties
            }
            onClick={entry.onOpen}
          >
            <ExamLabel exam={exam} entry={entry} namesSameDay={path.exam.hasRoomForNames} />
          </button>
        )}
        {hour.light === 'sun' && <TodayRays path={path} />}
        <TodayMarker
          at={path.marker}
          size={path.markerSize}
          cards={cards}
          studiedToday={studiedToday}
          uncounted={uncounted}
        />
        {!largeText && caption && (
          <p className="today-path-caption" style={{ left: path.caption.x, top: path.caption.y }}>
            {cards > 0 && !uncounted && <span className="sr-only">{countText(cards)} </span>}
            {caption}
          </p>
        )}
        {!largeText && reviewed !== undefined && (
          <p className="today-path-reviewed" style={{ left: path.dayLabel.left }}>
            {reviewed || NON_BREAKING_SPACE}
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
        {hasStudied && <RecentDays days={days.slice(-LISTED_DAYS)} />}
      </section>
      {largeText && (
        <p className="today-path-due text-center font-bold">
          {[day !== null && `Day ${countText(day)}`, caption && `${countBefore}${caption}`].filter(Boolean).join(' · ')}
        </p>
      )}
    </>
  );
}

/** Opens the study history on Wins once there is one. Before that it names the day's sky. */
function DayLabel({
  day,
  skyName,
  hasClimb,
  place: { besideExam, left, top },
  preloadWins,
}: Readonly<{
  day: number;
  skyName: string;
  hasClimb: boolean;
  place: ReturnType<typeof pathGeometry>['dayLabel'];
  preloadWins?: () => void;
}>) {
  const label = {
    'data-hides-words': !besideExam || undefined,
    style: { left, top },
  };
  if (!hasClimb) {
    return (
      <p {...label} className="today-path-day">
        <b>
          <span className="sr-only">Study day </span>
          <span aria-hidden="true">Day </span>
          {countText(day)}
        </b>
        <span aria-hidden="true">{skyName}</span>
      </p>
    );
  }
  return (
    <Link
      {...label}
      to={YOUR_CLIMB_PATH}
      className="today-path-day pressable"
      onPointerEnter={preloadWins}
      onFocus={preloadWins}
    >
      <b>
        <span className="sr-only">Study day {countText(day)}, See your climb</span>
        <span aria-hidden="true">Day {countText(day)}</span>
        {!besideExam && <ChevronRight aria-hidden="true" className="today-path-day-arrow size-5" />}
      </b>
      <span aria-hidden="true">
        See your climb
        <ChevronRight className="size-4" />
      </span>
    </Link>
  );
}

/** The sun comes up once when Today opens for a new day, and once more after the first review of that day. */
function useSunrise(username: string, day: number | null, studiedToday: boolean, examsLoading: boolean) {
  const isNew = () => day !== null && !sunriseWasShown(username, day, studiedToday);
  const { moving, startMotion, endMotion } = useEntranceMotion(isNew);
  const [shown, setShown] = useState({ day, studiedToday });
  if (shown.day !== day || shown.studiedToday !== studiedToday) {
    setShown({ day, studiedToday });
    if (isNew()) startMotion();
  }

  const [waitIsOver, setWaitIsOver] = useState(false);
  const waits = examsLoading && !waitIsOver;
  useEffect(() => {
    if (!waits) return;
    const timer = setTimeout(() => setWaitIsOver(true), LONGEST_WAIT_FOR_EXAMS_MS);
    return () => clearTimeout(timer);
  }, [waits]);
  useEffect(() => {
    if (moving && !waits && day !== null) rememberSunrise(username, day, studiedToday);
  }, [moving, waits, username, day, studiedToday]);

  const phase = waits ? 'waiting' : 'rising';
  return { rising: moving ? phase : undefined, endSunrise: endMotion };
}

function moonFace(hour: DayHour) {
  if (hour.light === 'sun' || hour.shadowX === null) return undefined;
  return { '--today-moon-shadow-at': `${50 + (hour.shadowX / MOON_RADIUS) * 50}%` } as CSSProperties;
}

function uncountedCaption(countFailed: boolean) {
  return countFailed ? 'Couldn’t count today’s cards' : 'Counting today’s cards…';
}

function markerCaption({
  dueCards,
  cards,
  studiedToday,
  newCardsLeft,
}: Readonly<{ dueCards: number; cards: number; studiedToday: boolean; newCardsLeft: boolean }>) {
  if (dueCards > 0) return `${cardNoun(dueCards)} due today`;
  if (cards > 0) return `new ${cardNoun(cards)} today`;
  if (!studiedToday) return 'No cards due today';
  return newCardsLeft ? null : 'All clear';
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
  const chevron = <ChevronRight aria-hidden="true" className="size-5" />;
  return (
    <>
      <b>
        {daysLeftText(exam.daysLeft)}{' '}
        {exam.daysLeft > 0 ? (
          <span className="today-path-exam-date">
            {savedExamDayText(exam.date, today)}
            {chevron}
          </span>
        ) : (
          chevron
        )}
      </b>
      <span>
        <span className="today-path-exam-text">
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
  cards,
  studiedToday,
  uncounted,
}: Readonly<{
  at: { x: number; y: number };
  size: number;
  cards: number;
  studiedToday: boolean;
  uncounted: boolean;
}>) {
  const count = cards > LARGEST_SHOWN_COUNT ? `${countText(LARGEST_SHOWN_COUNT)}+` : countText(cards);
  const nothingDue = studiedToday ? 'done' : 'rest';
  const countedState = cards > 0 ? 'due' : nothingDue;
  const state = uncounted ? 'uncounted' : countedState;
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
        {state === 'uncounted' && <span className="today-marker-dots" />}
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
  return (
    <svg
      viewBox={`0 0 ${width} ${path.height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      className="today-path-drawing"
    >
      {path.walked && <path className="today-walked" d={path.walked} />}
      {path.ahead && <path className="today-ahead" data-adds-exam={addsExam || undefined} d={path.ahead} />}
      {showsDays &&
        path.pastDays.map(({ date, studied, x, y }) => (
          <path
            key={date}
            className="today-past-day"
            data-studied={studied || undefined}
            transform={`translate(${x} ${y}) scale(${path.dayScale})`}
            d={studied ? STUDIED_DAY : MISSED_DAY}
          />
        ))}
      {showsDays &&
        path.dayDots.map(({ x, y }) => (
          <circle key={x} className="today-day-ahead" cx={x} cy={y} r={4.5 * path.dayScale} />
        ))}
    </svg>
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
  examTextHeight: 0,
  dayNumberWidth: 0,
  dayNumberHeight: 0,
  dayHourWidth: 0,
  dayHourHeight: 0,
  captionWidth: 0,
  captionHeight: 0,
  reviewedHeight: 0,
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
  scene.querySelectorAll(
    '.today-path-space, .today-path-exam, .today-path-exam-space, .today-path-caption, .today-path-reviewed, .today-path-day > *',
  );

function measureScene(scene: HTMLElement): PathSpace {
  const box = (selector: string) => scene.querySelector<HTMLElement>(selector);
  const free = box('.today-path-space');
  const caption = box('.today-path-caption');
  const examTitle = box('.today-path-exam > b');
  const examText = box('.today-path-exam-text');
  const dayNumber = box('.today-path-day > b');
  const dayHour = box('.today-path-day > span');
  return {
    width: scene.clientWidth,
    height: free?.offsetHeight ?? 0,
    gutter: Math.max(SMALLEST_GUTTER_PX, free?.offsetLeft ?? 0),
    examHeight: box('.today-path-exam, .today-path-exam-space')?.offsetHeight ?? 0,
    examTextWidth: Math.max(examTitle?.offsetWidth ?? 0, examText?.offsetWidth ?? 0),
    examTextHeight: (examTitle?.offsetHeight ?? 0) + (examText?.offsetHeight ?? 0),
    dayNumberWidth: dayNumber?.offsetWidth ?? 0,
    dayNumberHeight: dayNumber?.offsetHeight ?? 0,
    dayHourWidth: dayHour?.offsetWidth ?? 0,
    dayHourHeight: dayHour?.offsetHeight ?? 0,
    captionWidth: caption?.offsetWidth ?? 0,
    captionHeight: caption?.offsetHeight ?? 0,
    reviewedHeight: box('.today-path-reviewed')?.offsetHeight ?? 0,
  };
}

function isSameSpace(one: PathSpace, other: PathSpace) {
  return (Object.keys(one) as (keyof PathSpace)[]).every((key) => one[key] === other[key]);
}
