import './climb-colors.css';
import './climb.css';
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import { GraduationCap } from 'lucide-react';
import { useLocation } from 'react-router';
import { YOUR_CLIMB_ID } from '../../../shared/navigation/paths';
import { countText } from '../../../shared/ui/cardCount';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { nextMilestone, reachedOn, type Aces } from '../application/aces';
import { stepChange, type Climb, type ClimbChange, type ClimbHistory, type ClimbStep } from '../application/climb';
import { ClimbArrow } from './ClimbArrow';
import { ClimbRangeSwitch } from './ClimbRangeSwitch';
import {
  firstExam,
  firstWeeksText,
  gainNoun,
  gainText,
  inTheLastText,
  latestChangeText,
  phoneTotalText,
  rowNameText,
  sinceText,
  spokenExamText,
  stepChangeText,
  stepDateText,
  type ChangeText,
} from './climbPresentation';
import { ClimbRow } from './ClimbRow';
import { climbRowLayout, isWideRow, type RowSpace } from './climbRowGeometry';
import { NightStars } from './NightStars';
import { useClimb, useRowSpace } from './useClimb';

/** What the learner gained, and every Ace since the first one, or every card started before it. */
export function YourClimb({ aces }: Readonly<{ aces: Aces }>) {
  const { climb, exams, today, count, cardsStarted } = aces;
  const firstAceOn = reachedOn(aces, 1);
  const history = useMemo(
    // The server reads the day and the counts apart, so at midnight the first rating can be a day ahead.
    () =>
      climb?.length &&
      climb[0].day <= today && { today, aces: count, cardsStarted, firstAceOn, days: climb, exams: exams ?? [] },
    [climb, exams, today, count, cardsStarted, firstAceOn],
  );
  return history ? <ClimbCard history={history} /> : null;
}

function ClimbCard({ history }: Readonly<{ history: ClimbHistory }>) {
  const card = useRef<HTMLElement>(null);
  const space = useRowSpace(card);
  return (
    <section ref={card} id={YOUR_CLIMB_ID} tabIndex={-1} aria-label="Your climb" className="climb night-panel">
      {space && <ClimbContent card={card} history={history} space={space} />}
    </section>
  );
}

/**
 * The link on Today points here, but the page scrolls to its target before the counts have loaded. The card is empty
 * until its width is known, so this belongs to its content: an empty card at the end of a page can't scroll into view.
 */
function useArrival(card: RefObject<HTMLElement | null>) {
  const { hash, key } = useLocation();
  const requestFocus = useContext(FocusRequestContext);
  const isTarget = hash === `#${YOUR_CLIMB_ID}`;
  // Before the paint, so the page never shows from its top first.
  useLayoutEffect(() => {
    if (isTarget) card.current?.scrollIntoView({ behavior: 'instant' });
  }, [isTarget, key, card]);
  // Later than the page's title, which takes the focus of every new page.
  useEffect(() => {
    if (!isTarget) return;
    requestFocus(card.current);
    // Focus scrolls too, but only far enough to show the card's nearest edge.
    card.current?.scrollIntoView({ behavior: 'instant' });
  }, [isTarget, key, card, requestFocus]);
}

function ClimbContent({
  card,
  history,
  space,
}: Readonly<{ card: RefObject<HTMLElement | null>; history: ClimbHistory; space: RowSpace }>) {
  const { climb, chosen, choose, ranges, pickRange } = useClimb(history, space);
  useArrival(card);
  const [rowHasFocus, setRowHasFocus] = useState(false);
  const isWide = isWideRow(space);
  const latest = climb.steps.length - 1;
  const milestone = nextMilestone(climb.counts === 'aces' ? climb.total : 0);
  const row = climbRowLayout(climb, chosen, space);

  function moveByKey(key: string) {
    const shown = chosen ?? latest;
    const [earlier, later] = [shown - 1, shown + 1];
    const to = {
      ArrowLeft: earlier,
      ArrowDown: earlier,
      ArrowRight: later,
      ArrowUp: later,
      Home: 0,
      End: latest,
      Escape: chosen === null ? undefined : latest,
    }[key];
    if (to !== undefined) choose(to);
    return to !== undefined;
  }

  return (
    <div className="climb-body" data-wide={isWide || undefined} data-fresh={climb.isFresh || undefined}>
      <NightStars />
      <h3 className="climb-title">Your climb</h3>
      {ranges.length > 0 && <ClimbRangeSwitch ranges={ranges} range={climb.range} onPick={pickRange} />}
      {/* The row speaks each move as its own value. */}
      <output className="climb-read" aria-live={rowHasFocus ? 'off' : 'polite'}>
        {chosen === null ? (
          <Now climb={climb} milestone={milestone} today={history.today} isWide={isWide} />
        ) : (
          <Past climb={climb} index={chosen} history={history} isWide={isWide} />
        )}
      </output>
      <p className="climb-row-name" style={{ '--name-down': `${row.rowNameDown}px` } as CSSProperties}>
        {rowNameText(climb)}
      </p>
      <ClimbRow
        climb={climb}
        today={history.today}
        nextMilestone={milestone}
        space={space}
        row={row}
        chosen={chosen}
        text={chosen === null ? spokenNow(climb, history) : spokenStep(climb, chosen, history)}
        onChoose={choose}
        onTap={(index) => choose(index === chosen ? null : index)}
        onKey={moveByKey}
        onFocusChange={setRowHasFocus}
      />
    </div>
  );
}

type NowProps = Readonly<{ climb: Climb; milestone: number; today: string; isWide: boolean }>;

function Now({ climb, milestone, today, isWide }: NowProps) {
  const { range, gain, change, isFresh, isRunningOutOfCards, total, cardsStarted, recentExams } = climb;
  const exam = <Exam exams={recentExams} today={today} />;
  if (isFresh) return <NowInWords {...firstWeeksText(climb, milestone)}>{exam}</NowInWords>;
  if (range === 'all' && isRunningOutOfCards && gain === 0) {
    const isFinished = total === cardsStarted;
    const words = {
      title: isFinished ? `All ${countText(total)} cards` : `${countText(total)} of ${countText(cardsStarted)}`,
      next: isFinished ? 'are Aces now.' : 'cards are Aces.',
    };
    const onlyCard = { title: 'Your only card', next: 'is an Ace now.' };
    return <NowInWords {...(cardsStarted === 1 ? onlyCard : words)}>{exam}</NowInWords>;
  }
  if (range === 'all')
    return (
      <>
        <BigCount text={isWide ? countText(total) : phoneTotalText(total)} noun={gainNoun(total, climb)} isLatest>
          <span>{sinceText(climb, today)}</span> {exam}
        </BigCount>
        {gain > 0 && <Change way="up" amount={`${countText(gain)} more`} than={inTheLastText(climb)} />}
      </>
    );
  return (
    <>
      <BigCount text={gainText(gain, isWide)} noun={gainNoun(gain, climb)} isLatest>
        <span>{inTheLastText(climb)}</span> {exam}
      </BigCount>
      {change && <Change way={change.way} {...latestChangeText(change, climb)} />}
    </>
  );
}

function NowInWords({ title, next, children }: Readonly<{ title: string; next: string; children: ReactNode }>) {
  return (
    <span className="climb-first-words">
      <b>{title}</b> <span>{next}</span> <span className="climb-more">{children}</span>
    </span>
  );
}

type PastProps = Readonly<{ climb: Climb; index: number; history: ClimbHistory; isWide: boolean }>;

function Past({ climb, index, history: { today, firstAceOn }, isWide }: PastProps) {
  const step = climb.steps[index];
  const change = stepChange(climb, index, firstAceOn);
  return (
    <>
      <BigCount text={gainText(step.gain, isWide)} noun={gainNoun(step.gain, climb)}>
        <span>{stepDateText(step, climb, today)}</span> <Exam exams={step.exams} today={today} />
      </BigCount>
      {change && <Change way={change.way} {...stepChangeText(change, climb)} />}
    </>
  );
}

type BigCountProps = Readonly<{ text: string; noun: string; isLatest?: boolean; children: ReactNode }>;

function BigCount({ text, noun, isLatest, children }: BigCountProps) {
  return (
    <span className="climb-gain" data-latest={isLatest} data-long={text.length > 5 || undefined}>
      <span>
        <b>{text}</b> <span>{noun}</span>
      </span>{' '}
      <span className="climb-more">{children}</span>
    </span>
  );
}

function Exam({ exams, today }: Readonly<{ exams: ClimbStep['exams']; today: string }>) {
  const exam = firstExam(exams, today);
  if (!exam) return null;
  return (
    <span className="climb-exam">
      <i>
        <GraduationCap aria-hidden="true" />
      </i>
      <span>{exam.text}</span>
      {exam.others > 0 && <span>+{exam.others}</span>}
    </span>
  );
}

function Change({ way, amount, than }: Pick<ClimbChange, 'way'> & ChangeText) {
  return (
    <span className="climb-change" data-way={way}>
      <ClimbArrow way={way} />
      <b>{amount}</b> <span>{than}</span>
    </span>
  );
}

function spokenNow(climb: Climb, history: ClimbHistory) {
  const { range, steps, total, recentExams } = climb;
  if (range !== 'all') return spokenStep(climb, steps.length - 1, history);
  const exam = firstExam(recentExams, history.today);
  return [`Now, ${countText(total)} in all`, exam && spokenExamText(exam)].filter(Boolean).join(', ');
}

/** "Oct 5 to 18, +14 Aces, 120 in all, Exam: Midterms, Oct 10, 3 more than the 2 weeks before" */
function spokenStep(climb: Climb, index: number, { today, firstAceOn }: ClimbHistory) {
  const step = climb.steps[index];
  const exam = firstExam(step.exams, today);
  const change = stepChange(climb, index, firstAceOn);
  const changeWords = change && stepChangeText(change, climb);
  return [
    stepDateText(step, climb, today),
    `${gainText(step.gain, true)} ${gainNoun(step.gain, climb)}`,
    `${countText(step.total)} in all`,
    exam && spokenExamText(exam),
    changeWords && `${changeWords.amount} ${changeWords.than}`,
  ]
    .filter(Boolean)
    .join(', ');
}
