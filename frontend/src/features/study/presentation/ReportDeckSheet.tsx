import { useMutation } from '@tanstack/react-query';
import { Check, Lock } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { REPORT_REASONS, TooManyReports, type ReportReason } from '../../catalog/application/sharedDeck';
import { indigoGlassButton, indigoGlassOutlineButton, pairedButton } from '../../../shared/ui/buttonStyles';
import { DeckActionMenuHeading, DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';

export type ReportDeckSheetProps = Readonly<{
  sharer: string;
  onSend: (reason: ReportReason) => Promise<void>;
  onSent: () => void;
  onClose: () => void;
}>;

export function ReportDeckSheet({ sharer, onSend, onSent, onClose }: ReportDeckSheetProps) {
  const headingId = useId();
  const [chosen, setChosen] = useState<ReportReason | null>(null);
  const report = useMutation({ mutationFn: onSend, networkMode: 'always', onSuccess: onSent });
  const problem = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (report.isError) problem.current?.scrollIntoView?.({ block: 'nearest' });
  }, [report.isError]);
  return (
    <DeckActionModal
      headingId={headingId}
      view="menu"
      onBack={onClose}
      onCloseGesture={onClose}
      saving={report.isPending}
    >
      <DeckActionMenuHeading
        headingId={headingId}
        title="Report this deck"
        detail="What’s wrong with it?"
        closeLabel="Close"
        onClose={onClose}
      />
      <div className="dialog-scroll">
        <fieldset className="action-group mt-0!" aria-labelledby={headingId}>
          {REPORT_REASONS.map(({ reason, label, ...more }) => (
            <label key={reason} className={`action-row report-reason ${'hint' in more ? 'list-row-two-line' : ''}`}>
              <span className="grid min-w-0 gap-0.5 wrap-anywhere">
                <span>{label}</span>
                {'hint' in more && <span className="text-label font-normal text-muted">{more.hint}</span>}
              </span>
              <input
                type="radio"
                name={headingId}
                value={reason}
                className="sr-only"
                checked={chosen === reason}
                onChange={() => setChosen(reason)}
              />
              <span aria-hidden="true" className="report-reason-mark">
                <Check className="size-4" />
              </span>
            </label>
          ))}
        </fieldset>
        <p className="mt-3 flex items-center gap-2 px-2 text-label text-pretty text-muted">
          <Lock aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 wrap-anywhere">{sharer} won’t see who reported it.</span>
        </p>
      </div>
      {report.isError && (
        <div ref={problem} className="mt-3">
          <ProblemMessage>
            {report.error instanceof TooManyReports
              ? 'Too many reports from your network. Try again in a few minutes.'
              : 'Couldn’t send your report. Check your connection and try again.'}
          </ProblemMessage>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2" aria-busy={report.isPending}>
        <FocusKeepingButton
          unavailable={report.isPending}
          className={`${indigoGlassOutlineButton} ${pairedButton}`}
          onClick={onClose}
        >
          Cancel
        </FocusKeepingButton>
        <FocusKeepingButton
          unavailable={chosen === null || report.isPending}
          className={`${indigoGlassButton} ${pairedButton}`}
          onClick={() => chosen && report.mutate(chosen)}
        >
          {report.isPending ? 'Sending…' : 'Send report'}
        </FocusKeepingButton>
      </div>
    </DeckActionModal>
  );
}
