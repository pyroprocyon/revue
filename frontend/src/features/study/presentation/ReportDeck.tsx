import { Check } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ReportReason } from '../../catalog/application/sharedDeck';
import { pageModule } from '../../../shared/navigation/usePageModule';
import { textLink, textLinkTarget } from '../../../shared/ui/buttonStyles';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { useNextScreenTapGuard } from './cardTaps';
import type { ReportDeckSheetProps } from './ReportDeckSheet';

// Few visitors report a deck, and the sheet brings as much code as the cover itself.
const { usePageModule: useReportDeckSheet, preload: loadReportDeckSheet } = pageModule(
  () => import('./ReportDeckSheet').then(({ ReportDeckSheet }) => ReportDeckSheet),
  { retryOnError: true },
);

export type DeckReporting = Readonly<{
  sent: boolean;
  open: () => void;
  sheet: ReactNode;
}>;

/** One report for the whole visit, from the cover or after the cards. */
export function useDeckReporting(sharer: string, send: (reason: ReportReason) => Promise<void>): DeckReporting {
  const [step, setStep] = useState<'closed' | 'open' | 'sent'>('closed');
  return {
    sent: step === 'sent',
    open: () => setStep('open'),
    sheet: step === 'open' && (
      <DeferredReportSheet
        sharer={sharer}
        onSend={send}
        onSent={() => setStep('sent')}
        onClose={() => setStep('closed')}
      />
    ),
  };
}

function DeferredReportSheet(props: ReportDeckSheetProps) {
  const sheet = useReportDeckSheet();
  return sheet && 'component' in sheet ? <sheet.component {...props} /> : null;
}

/** Loads the sheet on the first press, and opens it only if the visitor is still on this line by then. */
function useOpenReport(open: () => void) {
  const [loading, setLoading] = useState<'no' | 'yes' | 'failed'>('no');
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  async function press() {
    setLoading('yes');
    try {
      await loadReportDeckSheet();
      if (!shown.current) return;
      setLoading('no');
      open();
    } catch {
      if (shown.current) setLoading('failed');
    }
  }
  return { loading, press };
}

/** A quiet line with a link that opens the report. Once it is sent, the line says so. */
export function ReportLine({
  reporting,
  linkText,
  children,
}: Readonly<{ reporting: DeckReporting; linkText: string; children?: ReactNode }>) {
  const { sent } = reporting;
  const { loading, press } = useOpenReport(reporting.open);
  const line = useRef<HTMLParagraphElement>(null);
  const sentBefore = useRef(sent);
  // The button that opened the report is gone, so focus would fall back to the page.
  useEffect(() => {
    if (sent && !sentBefore.current) line.current?.focus({ preventScroll: true });
    sentBefore.current = sent;
  }, [sent]);
  return (
    <div className="report-line" {...useNextScreenTapGuard()}>
      {sent ? (
        <p ref={line} tabIndex={-1} className="flex items-center gap-2 outline-none">
          <Check aria-hidden="true" className="size-5 shrink-0 text-success" />
          Thanks. Your report was sent.
        </p>
      ) : (
        <>
          {loading === 'failed' ? (
            <span role="alert">The report couldn’t open. Check your connection.</span>
          ) : (
            children && <span>{children}</span>
          )}
          <FocusKeepingButton
            aria-haspopup="dialog"
            aria-busy={loading === 'yes'}
            className={textLinkTarget}
            unavailable={loading === 'yes'}
            onClick={() => void press()}
          >
            <span className={textLink}>{loading === 'failed' ? 'Try again' : linkText}</span>
          </FocusKeepingButton>
        </>
      )}
    </div>
  );
}
