import { Check } from 'lucide-react';
import { useId, useRef } from 'react';
import { Link } from 'react-router';
import { SAVED_SET_LIMIT } from '../application/library';
import type { ReviewerSave } from './useSaveReviewer';
import { LIBRARY_PATH, setPath, signInPath } from '../../../shared/navigation/paths';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { WhenSlow } from '../../../shared/ui/WhenSlow';

type SaveSetControlsProps = Readonly<{
  reviewerSave: ReviewerSave;
  setKey: string;
  saveButtonClass: string;
  openButtonClass: string;
}>;

export function SaveSetControls({ reviewerSave, setKey, saveButtonClass, openButtonClass }: SaveSetControlsProps) {
  const { id, status, rechecking, save, checkAgain } = reviewerSave;
  const savedStatusId = useId();
  const restoreActionFocus = useRef(false);

  function focusResult(element: HTMLElement | null) {
    if (!element || !restoreActionFocus.current) return;
    restoreActionFocus.current = false;
    if (document.activeElement === document.body) element.focus();
  }

  function runFrom(button: HTMLButtonElement, action: () => void) {
    restoreActionFocus.current = document.activeElement === button;
    action();
  }

  switch (status) {
    case 'signed-out':
      return null;
    case 'saving':
      return (
        <div>
          <button type="button" className={saveButtonClass} disabled aria-busy>
            Saving…
          </button>
          <output className="sr-only">Waiting for confirmation.</output>
        </div>
      );
    case 'unavailable':
      return (
        <ProblemMessage ref={focusResult} tabIndex={-1}>
          This reviewer is no longer available to save.
        </ProblemMessage>
      );
    case 'saved-set-limit':
      return (
        <div className="space-y-2">
          <ProblemMessage>
            Your Library holds up to {SAVED_SET_LIMIT} saved reviewers. Remove a reviewer to make room.
          </ProblemMessage>
          <Link ref={focusResult} to={`${LIBRARY_PATH}?shelf=saved`} className={saveButtonClass}>
            Open Library
          </Link>
        </div>
      );
    case 'unknown':
    case 'expired-form':
      return (
        <div>
          <button
            type="button"
            ref={focusResult}
            className={saveButtonClass}
            onClick={(event) => runFrom(event.currentTarget, () => void save())}
          >
            Try saving again
          </button>
          <ProblemMessage className="mt-2 px-1">
            {status === 'unknown'
              ? 'We couldn’t confirm the save. Trying again won’t create a duplicate.'
              : 'Your sign-in changed in another tab, so this reviewer wasn’t saved. Try again.'}
          </ProblemMessage>
        </div>
      );
    case 'checking':
      return (
        <div data-loading-slot="save" className="min-h-target">
          <WhenSlow>
            <div className="grid min-h-target place-items-center rounded-control border border-line px-2">
              <span className="loading-bar" data-loading-indicator aria-hidden="true" />
              <output className="sr-only">Checking saved status…</output>
            </div>
          </WhenSlow>
        </div>
      );
    case 'check-failed':
      return (
        <div>
          <button
            type="button"
            ref={focusResult}
            className={saveButtonClass}
            disabled={rechecking}
            aria-busy={rechecking}
            onClick={(event) => runFrom(event.currentTarget, checkAgain)}
          >
            Check again
          </button>
          <ProblemMessage className="mt-2 px-1">Saved status couldn’t load.</ProblemMessage>
        </div>
      );
    case 'sign-in-to-save':
      return (
        <Link ref={focusResult} to={signInPath(setPath(setKey))} className={`${saveButtonClass} loading-reveal`}>
          Sign in to save
        </Link>
      );
    case 'saved':
      return (
        <Link
          ref={focusResult}
          to={`${LIBRARY_PATH}?shelf=saved&set=${id}`}
          aria-labelledby={`${savedStatusId}-link`}
          aria-describedby={savedStatusId}
          className={`${openButtonClass} loading-reveal flex-wrap gap-x-2 gap-y-1`}
        >
          <span id={`${savedStatusId}-link`}>Open Library</span>
          <span
            aria-hidden="true"
            className="status-label inline-flex items-center gap-1 bg-saved-set-soft text-saved-set"
          >
            <Check className="size-4 shrink-0" />
            Saved
          </span>
          <span id={savedStatusId} className="sr-only">
            Saved to your Library
          </span>
        </Link>
      );
    case 'not-saved':
      return (
        <button
          type="button"
          ref={focusResult}
          className={`${saveButtonClass} loading-reveal`}
          aria-disabled={rechecking}
          aria-busy={rechecking}
          onClick={(event) => {
            if (!rechecking) runFrom(event.currentTarget, () => void save());
          }}
        >
          Save to Library
        </button>
      );
  }
}
