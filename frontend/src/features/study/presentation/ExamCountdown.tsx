import { CalendarDays, CalendarPlus, Check, ChevronRight, type LucideIcon } from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import { cardNoun, countText } from '../../../shared/ui/cardCount';
import { newCardsThatWontFit, type Exam, type ExamNewCards, type ExamOverview } from '../application/exams';
import { WontStartNote } from './CardsThatWontStart';
import { ExamDaysLeft } from './ExamDaysLeft';
import { examNoun, sameDayText, savedExamDayText, type ExamEntryText } from './examPresentation';

type Open = (event: MouseEvent<HTMLButtonElement>) => void;
export type ExamEntry = ExamEntryText & Readonly<{ onOpen: Open }>;
type NearestFacts = NonNullable<ExamOverview['nearest']>;

export const examCard = 'rounded-card pearl-card p-[min(0.5rem,8px)]';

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
      {(reviewedCards(facts) > 0 || newCardsThatWontFit({ nearest: facts })) && (
        <div className="mx-1 mt-1 grid gap-2 border-t border-line pt-3 pb-1 text-label text-muted sm:mx-2 @min-[34rem]:ms-14">
          <StudyFacts facts={facts} />
        </div>
      )}
    </section>
  );
}

/** What the sky and the review card leave to say about the nearest test. */
export function ExamNotes({
  exam,
  sameDay,
  namesTest,
  nothingDueToday,
  wontFit,
}: Readonly<{
  exam: Exam;
  sameDay: readonly Exam[];
  namesTest: boolean;
  nothingDueToday: boolean;
  wontFit: ExamNewCards | undefined;
}>) {
  return (
    <section aria-label={`Next ${examNoun(exam.type)}`} className="grid gap-2 p-2 text-label text-muted sm:p-3">
      {namesTest && (
        <p className="wrap-anywhere">
          For {exam.name}
          {sameDay.length > 0 && ` ${sameDayText(sameDay)}`}
        </p>
      )}
      {nothingDueToday && <NothingDueToday />}
      {wontFit && <WontStartNote newCards={wontFit} />}
    </section>
  );
}

export function reviewedCards({ studyDone }: NearestFacts) {
  return studyDone?.cards ?? 0;
}

function StudyFacts({ facts }: Readonly<{ facts: NearestFacts }>) {
  const wontFit = newCardsThatWontFit({ nearest: facts });
  return (
    <>
      {facts.studyDone && reviewedCards(facts) > 0 && <StudyDone {...facts.studyDone} />}
      {wontFit && <WontStartNote newCards={wontFit} />}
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

export function ExamEntryRow({ entry }: Readonly<{ entry: ExamEntry }>) {
  return (
    <ExamCardRow icon={entry.opens === 'list' ? CalendarDays : CalendarPlus} onClick={entry.onOpen}>
      <span className="wrap-anywhere">{entry.title}</span>
      <span className="text-label font-normal text-muted">{entry.detail}</span>
    </ExamCardRow>
  );
}

function ExamCardRow({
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
