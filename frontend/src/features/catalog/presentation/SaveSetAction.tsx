import { SaveSetControls } from './SaveSetControls';
import { useSaveReviewer, useSessionSnapshot } from './useSaveReviewer';
import { indigoGlassOutlineButton } from '../../../shared/ui/buttonStyles';

const saveButton = `${indigoGlassOutlineButton} w-full`;

type SaveSetActionProps = Readonly<{ shareCode: string; setKey: string }>;

/** The reviewer page's save button. Signed-out visitors get none, because the trial's end offers to save instead. */
export function SaveSetAction(props: SaveSetActionProps) {
  const session = useSessionSnapshot();
  return <SessionSaveAction key={session} session={session} {...props} />;
}

function SessionSaveAction({ shareCode, setKey, session }: SaveSetActionProps & Readonly<{ session: string }>) {
  const reviewerSave = useSaveReviewer(shareCode, session);
  if (reviewerSave.status === 'signed-out') return null;
  return (
    <div className="min-h-target">
      <SaveSetControls
        reviewerSave={reviewerSave}
        setKey={setKey}
        saveButtonClass={saveButton}
        openButtonClass={saveButton}
      />
    </div>
  );
}
