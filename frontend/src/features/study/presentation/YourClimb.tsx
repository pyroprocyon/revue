import './climb-colors.css';
import './climb.css';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { GraduationCap, Heart } from 'lucide-react';
import { useLocation } from 'react-router';
import { YOUR_CLIMB_ID } from '../../../shared/navigation/paths';
import { cardNoun, countText } from '../../../shared/ui/cardCount';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import type { Aces, DailyQuote } from '../application/aces';
import type { CardCounts, Climb, ClimbBar, ClimbChange, ClimbHistory } from '../application/climb';
import { ClimbArrow } from './ClimbArrow';
import { ClimbRangeSwitch } from './ClimbRangeSwitch';
import {
  barDateText,
  changeText,
  headline,
  milestoneText,
  rescueText,
  spokenBar,
  todayLines,
} from './climbPresentation';
import { ClimbRow } from './ClimbRow';
import { climbRowLayout, type RowSpace } from './climbRowGeometry';
import { NightStars } from './NightStars';
import { useClimb, useRowSpace } from './useClimb';

/** How many of the learner's cards are still theirs, how many slip away, and what the reviews caught in time. */
export function YourClimb({ aces }: Readonly<{ aces: Aces }>) {
  const { memory, exams, milestones, quote } = aces;
  const history = useMemo(() => memory && { memory, milestones, exams: exams ?? [] }, [memory, exams, milestones]);
  return history ? <ClimbCard history={history} quote={quote} /> : null;
}

function ClimbCard({ history, quote }: Readonly<{ history: ClimbHistory; quote?: DailyQuote }>) {
  const card = useRef<HTMLElement>(null);
  const space = useRowSpace(card);
  return (
    <section ref={card} id={YOUR_CLIMB_ID} tabIndex={-1} aria-label="Your climb" className="climb night-panel">
      {space && <ClimbContent card={card} history={history} space={space} quote={quote} />}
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
  quote,
}: Readonly<{ card: RefObject<HTMLElement | null>; history: ClimbHistory; space: RowSpace; quote?: DailyQuote }>) {
  const { climb, chosen, choose, ranges, pickRange } = useClimb(history, space);
  useArrival(card);
  const [rowHasFocus, setRowHasFocus] = useState(false);
  const latest = climb.bars.length - 1;
  const today = history.memory.today.end;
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
    <div className="climb-body" data-wide={space.isBesideWords || undefined}>
      <NightStars />
      <h3 className="climb-title">Your climb</h3>
      {ranges.length > 0 && <ClimbRangeSwitch ranges={ranges} range={climb.range} onPick={pickRange} />}
      {/* The row speaks each move as its own value. */}
      <output className="climb-read" aria-live={rowHasFocus ? 'off' : 'polite'}>
        {chosen === null ? (
          <Now climb={climb} today={today} />
        ) : (
          <Past bar={climb.bars[chosen]} climb={climb} today={today} />
        )}
      </output>
      <ClimbRow
        climb={climb}
        today={today}
        space={space}
        row={row}
        chosen={chosen}
        text={spokenBar(climb.bars[chosen ?? latest], climb, today)}
        onChoose={choose}
        onTap={(index) => choose(index === chosen ? null : index)}
        onKey={moveByKey}
        onFocusChange={setRowHasFocus}
      />
      {quote && <Quote quote={quote} />}
    </div>
  );
}

function Now({ climb, today }: Readonly<{ climb: Climb; today: string }>) {
  const { change, range, rescueTime } = climb;
  const { count, state } = headline(climb);
  return (
    <>
      <span className="climb-gain" data-now={count > 0 ? state : undefined}>
        <BigCount count={count} state={state} />{' '}
        <span className="climb-more">
          {rescueTime.rescued > 0 ? (
            <Rescue time={rescueTime} when={range === 'all' ? ' today' : ''} />
          ) : (
            todayLines(climb, today).map((line) => <span key={line}>{line}</span>)
          )}
        </span>
      </span>{' '}
      {change && <Change change={change} />}
    </>
  );
}

/** Unused lines stay in place, hidden, for the same reason as KeptText. */
function Past({ bar, climb, today }: Readonly<{ bar: ClimbBar; climb: Climb; today: string }>) {
  const { safe, fading, rescued, milestone, exams } = bar;
  return (
    <span className="climb-gain">
      <BigCount count={safe} state="safe" />{' '}
      <span className="climb-more">
        <span>{barDateText(bar, climb, today)}</span> <Rescue time={bar} when="" isHidden={rescued === 0} />{' '}
        <span className="climb-fading-words" hidden={rescued > 0 || fading === 0}>
          {countText(fading)} slipping away
        </span>{' '}
        <span className="climb-marks">
          <span
            className="climb-mark climb-ace-line"
            data-with-exam={exams.length > 0 || undefined}
            hidden={milestone === null}
          >
            <i>
              <Heart aria-hidden="true" />
            </i>
            <span>{milestone ? milestoneText(milestone) : 'No milestone'}</span>
          </span>{' '}
          <ExamLine exams={exams} />
        </span>
      </span>
    </span>
  );
}

const WORDS = {
  safe: 'still yours',
  fading: (
    <>
      slipping<span className="climb-away"> away</span>
    </>
  ),
};

function BigCount({ count, state }: Readonly<{ count: number; state: keyof typeof WORDS }>) {
  return (
    <span className="climb-count" data-digits={String(count).length}>
      <b>{countText(count)}</b>{' '}
      <span>
        <span>{cardNoun(count)} </span>
        {WORDS[state]}
      </span>
    </span>
  );
}

type RescueProps = Readonly<{ time: CardCounts; when: string; isHidden?: boolean }>;

/** The cards that slipped in this time, filled by the ones the reviews caught in time. */
function Rescue({ time, when, isHidden }: RescueProps) {
  return (
    <span className="climb-rescue" hidden={isHidden}>
      <span aria-hidden="true" className="climb-rescue-bar">
        <i style={{ width: `${(100 * time.rescued) / Math.max(1, time.faded)}%` }} />
      </span>
      {rescueText(time)}
      {when}
    </span>
  );
}

function ExamLine({ exams }: Pick<ClimbBar, 'exams'>) {
  const others = exams.length - 1;
  return (
    <span className="climb-mark climb-exam" hidden={exams.length === 0}>
      <i>
        <GraduationCap aria-hidden="true" />
      </i>
      <span>{exams[0]?.name ?? 'No exam'}</span> <span hidden={others < 1}>+{others}</span>
    </span>
  );
}

function Change({ change }: Readonly<{ change: ClimbChange }>) {
  const { amount, than } = changeText(change);
  return (
    <span className="climb-change" data-way={change.way}>
      <ClimbArrow way={change.way} />
      <b>{amount}</b> <span>{than}</span>
    </span>
  );
}

function Quote({ quote: { text, author, year } }: Readonly<{ quote: DailyQuote }>) {
  return (
    <figure className="climb-quote">
      <blockquote>“{text}”</blockquote>
      <figcaption>{year === null ? author : `${author}, ${year}`}</figcaption>
    </figure>
  );
}
