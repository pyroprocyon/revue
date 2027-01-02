import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { DAILY_NEW_CARDS_PATH } from '../../../shared/navigation/paths';
import { DAILY_NEW_CARD_LIMITS } from '../../../shared/product/studyRules';
import { accentSecondaryButton } from '../../../shared/ui/buttonStyles';
import { cardNoun, countText } from '../../../shared/ui/cardCount';
import { cardsThatWontStart, type ExamNewCards } from '../application/exams';
import { reviewCardRow, reviewCardRowText } from './reviewCardRow';

type Props = Readonly<{ newCards: ExamNewCards }>;

const HIGHEST_DAILY_LIMIT = Math.max(...DAILY_NEW_CARD_LIMITS);
const raiseLimitLabel = `Change to ${HIGHEST_DAILY_LIMIT} a day`;

export const canRaiseLimit = ({ dailyLimit }: ExamNewCards) => dailyLimit < HIGHEST_DAILY_LIMIT;

export function CardsThatWontStart({ newCards }: Props) {
  const waiting = cardsThatWontStart(newCards);
  return (
    <>
      <b className="font-semibold text-ink tabular-nums">
        {countText(waiting)} {cardNoun(waiting)} won’t start in time
      </b>{' '}
      at {newCards.dailyLimit} a day
    </>
  );
}

export function WontStartNote({ newCards }: Props) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <p className="text-balance">
        <CardsThatWontStart newCards={newCards} />
      </p>
      {canRaiseLimit(newCards) && (
        <Link to={DAILY_NEW_CARDS_PATH} className={`${accentSecondaryButton} grow @min-[34rem]:grow-0`}>
          {raiseLimitLabel}
        </Link>
      )}
    </div>
  );
}

export function RaiseLimitRow({ newCards }: Props) {
  return (
    <div className="mt-3 -mb-2 border-t border-line pt-1 @min-[34rem]:ml-12">
      <Link to={DAILY_NEW_CARDS_PATH} className={reviewCardRow}>
        <span className={reviewCardRowText}>
          <span className="text-label text-muted">
            <CardsThatWontStart newCards={newCards} />
          </span>
          <span className="text-label font-semibold text-accent-strong">{raiseLimitLabel}</span>
        </span>
        <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted" />
      </Link>
    </div>
  );
}
