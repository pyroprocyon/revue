import { Check } from 'lucide-react';
import { neutralGlassOutlineButton } from '../../../shared/ui/buttonStyles';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import type { ExamFeel, ExamResult, ExamResultDraft } from '../application/exams';
import { examFeelLabels, examFeelRatings, examFeels } from './examPresentation';
import { RATINGS, RecallMeter } from './ratings';

const feelInvitation = 'Good or bad, your answer helps us.';
export const scoreInvitation = 'Any score helps, high or low.';

const tinted = '[--glass-edge-color:var(--rating-ink)] [--glass-outline-soft:var(--rating-tint)]';
const pickedEdge = '[--glass-outline-edge-strength:70%]';

function ExamFeelAnswers({
  label,
  picked,
  saving,
  onPick,
  onKeep,
}: Readonly<{
  label: string;
  picked?: ExamFeel;
  saving: boolean;
  onPick: (feel: ExamFeel) => void;
  onKeep?: () => void;
}>) {
  return (
    <div className="@container">
      <fieldset
        aria-label={label}
        aria-busy={saving}
        className="grid min-w-0 gap-2 @min-[15rem]:grid-cols-2 @min-[34rem]:grid-cols-4"
      >
        {examFeels.map((feel) => {
          const rating = examFeelRatings[feel];
          const isPicked = feel === picked;
          const colors = `${isPicked || !picked ? tinted : ''} ${isPicked ? pickedEdge : ''}`;
          return (
            <button
              key={feel}
              type="button"
              aria-pressed={isPicked}
              className={`${neutralGlassOutlineButton} px-2! ${RATINGS[rating].paletteClass} ${colors}`}
              onClick={() => {
                if (saving) return;
                if (isPicked) onKeep?.();
                else onPick(feel);
              }}
            >
              {isPicked ? (
                <Check aria-hidden="true" className="size-6 shrink-0 text-(--rating-ink)" />
              ) : (
                <RecallMeter rating={rating} />
              )}
              <span>{examFeelLabels[feel]}</span>
            </button>
          );
        })}
      </fieldset>
    </div>
  );
}

export function ExamFeelQuestion({
  label,
  result,
  saving,
  failed,
  answeredHere,
  invitesScore = true,
  textInset = '',
  onPick,
  onKeep,
}: Readonly<{
  label: string;
  result: ExamResult | null | undefined;
  saving?: ExamResultDraft;
  failed: boolean;
  answeredHere: boolean;
  invitesScore?: boolean;
  textInset?: string;
  onPick: (feel: ExamFeel) => void;
  onKeep?: () => void;
}>) {
  const showsInvitation = invitesScore && result?.score === null;
  const picked = saving && 'feel' in saving ? saving.feel : result?.feel;
  return (
    <>
      {!result && <p className={`text-label text-pretty ${textInset}`}>{feelInvitation}</p>}
      <ExamFeelAnswers label={label} picked={picked} saving={saving !== undefined} onPick={onPick} onKeep={onKeep} />
      <output className="sr-only">{answeredHere && result && !saving && !failed && 'Saved.'}</output>
      {failed && (
        <ProblemMessage className={textInset}>
          We couldn’t confirm the save. Check your connection and try again.
        </ProblemMessage>
      )}
      {result && (answeredHere || showsInvitation) && (
        <div className={`grid gap-1 text-label ${textInset}`}>
          {answeredHere && !failed && (
            <p className={`text-pretty ${saving ? 'invisible' : ''}`}>
              <span className="me-2 font-semibold text-success">
                <Check aria-hidden="true" className="me-1 inline size-4 align-[-0.15em]" />
                Saved.
              </span>
              {replyTo(result).join(' ')}
            </p>
          )}
          {showsInvitation && <p className="text-pretty">{scoreInvitation}</p>}
        </div>
      )}
    </>
  );
}

export function replyTo({ feel, studyDays }: ExamResult): readonly [string, string?] {
  if (feel === 'BADLY' || feel === 'NOT_WELL') return ['Thank you for telling us.', 'We’re with you for the next one.'];
  if (!studyDays) return ['Nice work.'];
  return ['Nice work.', `You studied for it on ${studyDays} ${studyDays === 1 ? 'day' : 'days'}.`];
}
