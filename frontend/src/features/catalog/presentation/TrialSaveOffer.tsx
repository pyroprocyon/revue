import { useId } from 'react';
import { Link } from 'react-router';
import { SaveSetControls } from './SaveSetControls';
import { useSaveReviewer, useSessionSnapshot } from './useSaveReviewer';
import { pathWithReturnTo, REGISTER_PATH, setPath } from '../../../shared/navigation/paths';
import { blueAccentButton, secondaryButton } from '../../../shared/ui/buttonStyles';

const saveButton = `${blueAccentButton} w-full [--focus-ring-color:var(--color-saved-set)]`;
const openButton = `${secondaryButton} w-full`;

type TrialSaveOfferProps = Readonly<{ shareCode: string; setKey: string }>;

export function TrialSaveOffer(props: TrialSaveOfferProps) {
  const session = useSessionSnapshot();
  return <SessionSaveOffer key={session} session={session} {...props} />;
}

function SessionSaveOffer({ shareCode, setKey, session }: TrialSaveOfferProps & Readonly<{ session: string }>) {
  const headingId = useId();
  const reviewerSave = useSaveReviewer(shareCode, session);
  const { status } = reviewerSave;
  const words = offerWords(status);
  return (
    <section
      aria-labelledby={headingId}
      className="grid gap-3 border-t border-line bg-saved-set-soft px-compact-gutter py-4 sm:grid-cols-[minmax(0,1fr)_fit-content(18rem)] sm:items-center sm:gap-6 sm:px-6 sm:py-5"
    >
      <div className={status === 'checking' ? 'invisible' : ''}>
        <h2 id={headingId} className="text-section font-bold tracking-tight">
          {words.heading}
        </h2>
        {status !== 'unavailable' && <p className="mt-1 text-body text-pretty text-muted">{words.text}</p>}
      </div>
      {status === 'signed-out' ? (
        <Link to={pathWithReturnTo(REGISTER_PATH, setPath(setKey))} className={saveButton}>
          Save this reviewer
        </Link>
      ) : (
        <SaveSetControls
          reviewerSave={reviewerSave}
          setKey={setKey}
          saveButtonClass={saveButton}
          openButtonClass={openButton}
        />
      )}
    </section>
  );
}

function offerWords(status: ReturnType<typeof useSaveReviewer>['status']) {
  if (status === 'saved') {
    return {
      heading: 'You can keep reviewing',
      text: 'Saved to your Library. Its cards start as new in Today.',
    };
  }
  const place = status === 'signed-out' ? 'with a free account' : 'to your Library';
  return {
    heading: 'Keep reviewing these cards',
    text: `Save this reviewer ${place}. Each card comes back when it’s due.`,
  };
}
