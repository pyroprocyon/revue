import { CalendarDays, CalendarPlus, Check, ChevronRight, type LucideIcon } from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import { Link } from 'react-router';
import { DAILY_NEW_CARDS_PATH } from '../../../shared/navigation/paths';
import { DAILY_NEW_CARD_LIMITS } from '../../../shared/product/studyRules';
import { accentSecondaryButton } from '../../../shared/ui/buttonStyles';
import { cardNoun, countText } from '../../../shared/ui/cardCount';
import { cardsThatWontStart, type Exam, type ExamNewCards, type ExamOverview } from '../application/exams';
import { ExamDaysLeft } from './ExamDaysLeft';
import { examListTitle, examNoun, sameDayText, savedExamDayText } from './examPresentation';

type Open = (event: MouseEvent<HTMLButtonElement>) => void;
type NearestFacts = NonNullable<ExamOverview['nearest']>;

export const examCard = 'rounded-card pearl-card p-[min(0.5rem,8px)]';
const HIGHEST_DAILY_LIMIT = Math.max(...DAILY_NEW_CARD_LIMITS);

export function ExamCountdown({
  exam,
  sameDay,
  today,
  facts,
  nothingDueToday,
  onOpen,
}: Readonly<{
  exam: Exam;
  sameDay: readonly Exam[];
  today: string;
  facts: NearestFacts;
  nothingDueToday: boolean;
  onOpen: Open;
}>) {
  return (
    <section aria-label={`Next ${examNoun(exam.type)}`}>
      <ExamCardRow icon={CalendarDays} onClick={onOpen}>
        <span className="wrap-anywhere">{exam.name}</span>
        {sameDay.length > 0 && (
          <span className="text-label font-normal wrap-anywhere text-muted">{sameDayText(sameDay)}</span>
        )}
        <span className="text-label font-normal text-muted">
          <span className="inline-block max-w-full">{savedExamDayText(exam.date, today)}</span> ·{' '}
          <span className="inline-block max-w-full">
            <ExamDaysLeft daysLeft={exam.daysLeft} />
          </span>
        </span>
        {nothingDueToday && <NothingDueToday />}
      </ExamCardRow>
      {hasStudyFacts(facts) && (
        <div className="mx-1 mt-1 grid gap-2 border-t border-line pt-3 pb-1 text-label text-muted sm:mx-2 @min-[34rem]:ms-14">
          <StudyFacts facts={facts} />
        </div>
      )}
    </section>
  );
}

export function ExamFacts({
  exam,
  sameDay,
  facts,
  nothingDueToday,
}: Readonly<{ exam: Exam; sameDay: readonly Exam[]; facts: NearestFacts; nothingDueToday: boolean }>) {
  return (
    <section aria-label={`Next ${examNoun(exam.type)}`} className="grid gap-2 p-2 text-label text-muted sm:p-3">
      <p className="wrap-anywhere">
        For {exam.name}
        {sameDay.length > 0 && ` ${sameDayText(sameDay)}`}
      </p>
      {nothingDueToday && <NothingDueToday />}
      <StudyFacts facts={facts} />
    </section>
  );
}

export function hasStudyFacts({ newCards, studyDone }: NearestFacts) {
  return (studyDone?.cards ?? 0) > 0 || (newCards !== null && cardsThatWontStart(newCards) > 0);
}

function StudyFacts({ facts: { newCards, studyDone } }: Readonly<{ facts: NearestFacts }>) {
  return (
    <>
      {studyDone !== null && studyDone.cards > 0 && <StudyDone {...studyDone} />}
      {newCards !== null && cardsThatWontStart(newCards) > 0 && <NewCardsThatWontStart newCards={newCards} />}
    </>
  );
}

function NothingDueToday() {
  return (
    <span className="flex items-start gap-1 text-label font-normal text-muted">
      <Check aria-hidden="true" className="mt-[0.2em] size-4 shrink-0 text-success" />
      No cards due today
    </span>
  );
}

function StudyDone({ cards, days }: Readonly<{ cards: number; days: number }>) {
  return (
    <p>
      <b className="font-semibold text-ink tabular-nums">
        {countText(cards)} {cardNoun(cards)} reviewed
      </b>{' '}
      over {days} {days === 1 ? 'day' : 'days'}
    </p>
  );
}

function NewCardsThatWontStart({ newCards }: Readonly<{ newCards: ExamNewCards }>) {
  const waiting = cardsThatWontStart(newCards);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <p className="text-balance">
        <b className="font-semibold text-ink tabular-nums">
          {countText(waiting)} {cardNoun(waiting)} won’t start in time
        </b>{' '}
        at {newCards.dailyLimit} a day
      </p>
      {newCards.dailyLimit < HIGHEST_DAILY_LIMIT && (
        <Link to={DAILY_NEW_CARDS_PATH} className={`${accentSecondaryButton} grow @min-[34rem]:grow-0`}>
          Change to {HIGHEST_DAILY_LIMIT} a day
        </Link>
      )}
    </div>
  );
}

const addCardRow = 'py-1 first:pt-0 last:pb-0';

/** Holds the place on Today that the countdown takes once an exam is saved. */
export function AddExamCard({
  question,
  onAdd,
  onOpenList,
}: Readonly<{ question?: ReactNode; onAdd?: Open; onOpenList?: Open }>) {
  if (!question && !onAdd && !onOpenList) return null;
  return (
    <section aria-label={examListTitle} className={`@container ${examCard} divide-y divide-line`}>
      {question && <div className={addCardRow}>{question}</div>}
      {onAdd && (
        <div className={addCardRow}>
          <ExamCardRow icon={CalendarPlus} onClick={onAdd}>
            <span className="wrap-anywhere">Add a quiz or exam date</span>
            <span className="text-label font-normal text-muted">See how many days are left</span>
          </ExamCardRow>
        </div>
      )}
      {onOpenList && (
        <div className={addCardRow}>
          <ExamCardRow icon={CalendarDays} onClick={onOpenList}>
            {examListTitle}
          </ExamCardRow>
        </div>
      )}
    </section>
  );
}

export function ExamCardRow({
  icon: Icon,
  onClick,
  children,
}: Readonly<{ icon: LucideIcon; onClick: Open; children: ReactNode }>) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className="pressable list-row flex w-full items-center gap-[min(0.75rem,12px)] rounded-control py-1 ps-[min(0.25rem,4px)] pe-[min(0.5rem,8px)] text-start sm:ps-2 sm:pe-3"
      onClick={onClick}
    >
      <span className="collection-icon bg-accent-soft text-accent">
        <Icon aria-hidden="true" className="size-4" />
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">{children}</span>
      <ChevronRight aria-hidden="true" className="size-[min(1.25rem,20px)] shrink-0 text-muted" />
    </button>
  );
}
