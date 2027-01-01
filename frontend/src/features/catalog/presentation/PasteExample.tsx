import { useId } from 'react';
import { disclosureTarget } from '../../../shared/ui/Disclosure';

const PASTE_EXAMPLE =
  'What is an archipelago?\nA group of islands.\n\nWhat is a strait?\nA narrow channel connecting two bodies of water.';

function ExampleCards({ className = '' }: Readonly<{ className?: string }>) {
  return (
    <pre
      className={`${className} rounded-control border border-line bg-accent-soft p-4 font-sans wrap-anywhere whitespace-pre-wrap text-ink`}
    >
      {PASTE_EXAMPLE}
    </pre>
  );
}

function OtherFormats({ className = '' }: Readonly<{ className?: string }>) {
  return (
    <p className={className}>
      Copy two columns from a spreadsheet, or paste a plain-text export from another flashcard app. Q:&nbsp;and&nbsp;A:
      labels also work.
    </p>
  );
}

export function PasteExample() {
  return (
    <details className="mt-3 text-label text-muted">
      <summary
        className={`pressable ${disclosureTarget} content-center rounded-control font-semibold text-accent-strong`}
      >
        Example and other formats
      </summary>
      <ExampleCards className="mb-3" />
      <OtherFormats className="mb-3" />
    </details>
  );
}

export function PasteWaitingPane({ awaitsReply }: Readonly<{ awaitsReply: boolean }>) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="grid min-w-0 content-start gap-4 rounded-card border-[1.5px] border-dashed border-line p-6 text-muted-on-page"
    >
      <h2 id={headingId} className="text-label font-semibold text-ink">
        Your cards show up here
      </h2>
      {!awaitsReply && (
        <>
          <p className="text-label">
            Paste on the left. Each card appears here as Revue finds it, and you can tap one to fix it before you
            import.
          </p>
          <div className="grid gap-2">
            <h3 className="text-label font-semibold text-ink">Example</h3>
            <ExampleCards />
          </div>
          <OtherFormats className="text-label" />
        </>
      )}
    </section>
  );
}
