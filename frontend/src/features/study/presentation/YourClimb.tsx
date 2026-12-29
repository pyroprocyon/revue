import './climb-colors.css';
import './climb.css';
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { useLocation } from 'react-router';
import { YOUR_CLIMB_ID } from '../../../shared/navigation/paths';
import { countText } from '../../../shared/ui/cardCount';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { nextMilestone, reachedOn, type Aces } from '../application/aces';
import { stepChange, type Climb, type ClimbChange, type ClimbHistory, type ClimbStep } from '../application/climb';
import { ClimbArrow } from './ClimbArrow';
import {
  backAfterText,
  firstWeeksText,
  gainNoun,
  gainText,
  latestChangeText,
  stepChangeText,
  stepDateText,
  stepEvents,
  type ChangeText,
} from './climbPresentation';
import { ClimbRow } from './ClimbRow';
import { isWideRow, type RowSpace } from './climbRowGeometry';
import { NightStars } from './NightStars';
import { useClimb, useRowSpace, useWayBack } from './useClimb';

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
  const { climb, chosen, choose } = useClimb(history, space);
  useArrival(card);
  useWayBack(chosen !== null, card, { onEscape: close, onTapOutside: () => choose(null) });
  const requestFocus = useContext(FocusRequestContext);
  const [rowHasFocus, setRowHasFocus] = useState(false);
  const isWide = isWideRow(space);
  const afterTheRow = climb.steps.length;
  const milestone = nextMilestone(climb.counts === 'aces' ? climb.total : 0);

  function close() {
    choose(null);
    // The button leaves with the date it closes.
    requestFocus(card.current?.querySelector<HTMLElement>('[role=slider]') ?? null);
  }

  function moveByKey(key: string) {
    const shown = chosen ?? afterTheRow;
    const [earlier, later] = [shown - 1, shown + 1];
    const to = {
      ArrowLeft: earlier,
      ArrowDown: earlier,
      ArrowRight: later,
      ArrowUp: later,
      Home: 0,
      End: afterTheRow,
    }[key];
    if (to !== undefined) choose(to);
    return to !== undefined;
  }

  return (
    <div className="climb-body" data-wide={isWide || undefined} data-fresh={climb.isFresh || undefined}>
      <NightStars />
      <div className="climb-top">
        <h3>Your climb</h3>
        {chosen === null ? (
          <span aria-hidden="true">Tap a card</span>
        ) : (
          <button type="button" className="climb-back" onClick={close}>
            Close
          </button>
        )}
      </div>
      {/* The row speaks each move as its own value. */}
      <output className="climb-read" aria-live={rowHasFocus ? 'off' : 'polite'}>
        {chosen === null ? (
          <Now climb={climb} milestone={milestone} isWide={isWide} />
        ) : (
          <Past climb={climb} index={chosen} history={history} isWide={isWide} />
        )}
      </output>
      <p className="climb-row-name">{climb.counts === 'aces' ? 'How far you’ve come' : 'Cards started'}</p>
      <ClimbRow
        climb={climb}
        today={history.today}
        nextMilestone={milestone}
        space={space}
        chosen={chosen}
        text={chosen === null ? `Now, ${countText(climb.total)} in all` : spokenStep(climb, chosen, history)}
        onChoose={choose}
        onTap={(index) => choose(index === chosen ? null : index)}
        onKey={moveByKey}
        onFocusChange={setRowHasFocus}
      />
    </div>
  );
}

type NowProps = Readonly<{ climb: Climb; milestone: number; isWide: boolean }>;

function Now({ climb, milestone, isWide }: NowProps) {
  const { gain, days, change, isFresh, isRunningOutOfCards, daysAwayBefore, total, cardsStarted } = climb;
  const cardsText = `of ${countText(cardsStarted)} cards are Aces`;
  if (isFresh) return <NowInWords {...firstWeeksText(climb, milestone)} />;
  if (isRunningOutOfCards && gain === 0) {
    return total === cardsStarted ? (
      <NowInWords
        title={total === 1 ? 'Your only card' : `All ${countText(total)} cards`}
        next={total === 1 ? 'is an Ace now.' : 'are Aces now.'}
      />
    ) : (
      <NowInWords title={`${countText(total)} of ${countText(cardsStarted)}`} next="cards are Aces." />
    );
  }
  return (
    <>
      <span className="climb-when">How you’re progressing</span>
      <Gain gain={gain} noun={gainNoun(gain, climb)} isWide={isWide} isLatest>
        <span>in the last {days} days</span> {daysAwayBefore !== null && <span>{backAfterText(daysAwayBefore)}</span>}
      </Gain>
      {change && <Change way={change.way} {...latestChangeText(change, climb)} />}
      {isRunningOutOfCards && (
        <span className="climb-change">
          <b>{countText(total)}</b> <span>{cardsText}</span>
        </span>
      )}
    </>
  );
}

function NowInWords({ title, next }: Readonly<{ title: string; next: string }>) {
  return (
    <>
      <span className="climb-when">How you’re progressing</span>
      <span className="climb-first-words">
        <b>{title}</b> <span>{next}</span>
      </span>
    </>
  );
}

type PastProps = Readonly<{ climb: Climb; index: number; history: ClimbHistory; isWide: boolean }>;

function Past({ climb, index, history: { today, firstAceOn }, isWide }: PastProps) {
  const step = climb.steps[index];
  const change = stepChange(climb, index, firstAceOn);
  return (
    <>
      <span className="climb-when">{stepDateText(step, climb, today)}</span>
      <Gain gain={step.gain} noun={gainNoun(step.gain, climb)} isWide={isWide}>
        <Events step={step} today={today} />
      </Gain>
      {change && <Change way={change.way} {...stepChangeText(change, climb)} />}
    </>
  );
}

function Gain({
  gain,
  noun,
  isWide,
  isLatest,
  children,
}: Readonly<{ gain: number; noun: string; isWide: boolean; isLatest?: boolean; children: ReactNode }>) {
  const text = gainText(gain, isWide);
  return (
    <span className="climb-gain" data-latest={isLatest} data-long={text.length > 5 || undefined}>
      <span>
        <b>{text}</b> <span>{noun}</span>
      </span>{' '}
      <span className="climb-gain-more">{children}</span>
    </span>
  );
}

function Events({ step, today }: Readonly<{ step: ClimbStep; today: string }>) {
  const { exam, away } = stepEvents(step, today);
  return (
    <>
      {exam && (
        <span className="climb-exam" data-alone={away === null || undefined}>
          <span>{exam.text}</span>
          {exam.others && <span>{exam.others}</span>}
        </span>
      )}{' '}
      {away && <span>{away}</span>}
    </>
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

/** "Oct 5 to 18, +14 Aces, 120 in all, Exam: Midterms, Oct 10, 3 more than the 2 weeks before" */
function spokenStep(climb: Climb, index: number, { today, firstAceOn }: ClimbHistory) {
  const step = climb.steps[index];
  const { exam, away } = stepEvents(step, today);
  const change = stepChange(climb, index, firstAceOn);
  const changeWords = change && stepChangeText(change, climb);
  return [
    stepDateText(step, climb, today),
    `${gainText(step.gain, true)} ${gainNoun(step.gain, climb)}`,
    `${countText(step.total)} in all`,
    exam && `Exam: ${exam.text}${exam.others}`,
    away,
    changeWords && `${changeWords.amount} ${changeWords.than}`,
  ]
    .filter(Boolean)
    .join(', ');
}
