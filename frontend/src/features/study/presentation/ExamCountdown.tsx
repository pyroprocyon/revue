import { CalendarDays, CalendarPlus, Check, ChevronRight, type LucideIcon } from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import { Link } from 'react-router';
import { ACCOUNT_PATH } from '../../../shared/navigation/paths';
import { DAILY_NEW_CARD_LIMITS } from '../../../shared/product/studyRules';
import { accentSecondaryButton } from '../../../shared/ui/buttonStyles';
import { cardNoun, countText } from '../../../shared/ui/cardCount';
import { cardsThatWontStart, type Exam, type ExamNewCards, type ExamOverview } from '../application/exams';
import { ExamDaysLeft } from './ExamDaysLeft';
import { examListTitle, examNoun, savedExamDayText } from './examPresentation';

type Open = (event: MouseEvent<HTMLButtonElement>) => void;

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
  facts: NonNullable<ExamOverview['nearest']>;
  nothingDueToday: boolean;
  onOpen: Open;
}>) {
  const { newCards, studyDone } = facts;
  const showsStudyDone = studyDone !== null && studyDone.cards > 0;
  const showsNewCards = newCards !== null && cardsThatWontStart(newCards) > 0;
  return (
    <section aria-label={`Next ${examNoun(exam.type)}`}>
      <ExamCardRow icon={CalendarDays} onClick={onOpen}>
        <span className="wrap-anywhere">{exam.name}</span>
        {sameDay.length > 0 && (
          <span className="text-label font-normal wrap-anywhere text-muted">
            and {sameDay.length === 1 ? sameDay[0].name : `${sameDay.length} more`}
          </span>
        )}
        <span className="text-label font-normal text-muted">
          <span className="inline-block max-w-full">{savedExamDayText(exam.date, today)}</span> ·{' '}
          <span className="inline-block max-w-full">
            <ExamDaysLeft daysLeft={exam.daysLeft} />
          </span>
        </span>
        {nothingDueToday && (
          <span className="flex items-start gap-1 text-label font-normal text-muted">
            <Check aria-hidden="true" className="mt-[0.2em] size-4 shrink-0 text-success" />
            No cards due today
          </span>
        )}
      </ExamCardRow>
      {(showsStudyDone || showsNewCards) && (
        <div className="mx-1 mt-1 grid gap-2 border-t border-line pt-3 pb-1 text-label text-muted sm:mx-2 @min-[34rem]:ms-14">
          {showsStudyDone && <StudyDone {...studyDone} />}
          {showsNewCards && <NewCardsThatWontStart newCards={newCards} />}
        </div>
      )}
    </section>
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
        <Link
          to={`${ACCOUNT_PATH}#daily-new-cards-label`}
          className={`${accentSecondaryButton} grow @min-[34rem]:grow-0`}
        >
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
