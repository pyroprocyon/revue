import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { DECK_TITLE_MAX_LENGTH, type DeckFailureReason } from '../application/decks';
import type { DeckWriteState } from './useDecks';
import { useDeckSessionRecovery } from './useDeckSessionRecovery';
import { useHasUnsavedDeckChanges } from './UnsavedDeckChanges';
import { loadPage } from '../../../shared/navigation/pageLoads';
import { TODAY_PATH } from '../../../shared/navigation/paths';
import { indigoGlassButton, secondaryButton } from '../../../shared/ui/buttonStyles';
import { ButtonRow } from '../../../shared/ui/LayoutParts';

const PROBLEM_TEXT: Record<Exclude<DeckFailureReason, 'signed-out'>, string> = {
  'stale-card':
    'This card changed in another tab. Copy any text you want to keep, then close and reopen the editor to see the latest version.',
  'stale-deck': 'The deck changed in another tab. Check your Library before trying again.',
  'create-conflict': 'This save was already used. Check your Library before starting a new entry.',
  'expired-form': 'Your sign-in changed in another tab, so this change wasn’t saved. Try again.',
  'undo-expired': 'The Undo window has ended.',
  'deletion-unavailable': 'Deleting is paused right now, so nothing was deleted. Try again later.',
  'link-taken-down': 'Revue turned this link off after a report, so it can’t be turned on.',
  'not-found': 'This is no longer in your Library. It may have been deleted in another tab.',
  invalid: 'Check the text and try again. A card needs a question and an answer.',
  'deck-limit':
    'Your account has reached its deck limit. Deleted decks still count during the 24-hour recovery window.',
  'card-limit':
    'Your account has reached its card limit. Deleted cards still count during the 24-hour recovery window.',
  'text-limit':
    'Your account doesn’t have room for this much card text. Shorten it, or delete cards you no longer need. Deleted cards still count during the 24-hour recovery window.',
  outdated:
    'Revue changed while this page was open, so this wasn’t sent. Copy anything you typed, then go to Today. Your decks are still saved, and you can edit them again once they’re back.',
  unknown: 'We couldn’t confirm the change. Check your connection, then check this page before trying again.',
};

export function reservedCapacityMessage(seconds: number | undefined) {
  if (!seconds) return null;
  const countUnit = (value: number, unit: string) => `${value} ${unit}${value === 1 ? '' : 's'}`;
  const minutes = Math.ceil(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  const longerWait = [
    ...(hours ? [countUnit(hours, 'hour')] : []),
    ...(remainingMinutes ? [countUnit(remainingMinutes, 'minute')] : []),
  ].join(' and ');
  const wait = seconds <= 60 ? countUnit(seconds, 'second') : longerWait;
  return `Your recent deletion still reserves space for Undo. Try again in ${wait}.`;
}

export function DeckWriteProblem({
  state,
  namingDeck = false,
  deletingCard = false,
  focusOnFailure = false,
}: Readonly<{ state: DeckWriteState; namingDeck?: boolean; deletingCard?: boolean; focusOnFailure?: boolean }>) {
  const alertFocus = useFocusOnMount<HTMLParagraphElement>(focusOnFailure && state.status === 'failed');
  const { returnTo, redirect } = useDeckSessionRecovery();
  const hasDrafts = useHasUnsavedDeckChanges();
  if (state.status !== 'failed') return null;
  if (state.reason === 'signed-out') {
    if (!hasDrafts) return <SessionExpiredRedirect returnTo={returnTo} />;
    return (
      <div>
        <ProblemMessage {...(focusOnFailure && alertFocus)}>
          Your session expired. Copy any unsaved text before you sign in again.
        </ProblemMessage>
        <ButtonRow className="mt-3">
          <button type="button" className={secondaryButton} onClick={() => redirect(returnTo)}>
            Sign in again
          </button>
        </ButtonRow>
      </div>
    );
  }
  let message = reservedCapacityMessage(state.retryAfterSeconds) ?? PROBLEM_TEXT[state.reason];
  if (namingDeck && state.reason === 'invalid') {
    message = `Enter a deck name with ${DECK_TITLE_MAX_LENGTH} characters or fewer.`;
  }
  if (deletingCard && state.reason === 'stale-card') {
    message = 'This card changed in another tab. Choose Keep, then open Delete again to review the latest version.';
  }
  return (
    <div>
      <ProblemMessage {...(focusOnFailure && alertFocus)}>{message}</ProblemMessage>
      {state.reason === 'outdated' && (
        <ButtonRow className="mt-3">
          <button type="button" onClick={() => loadPage(TODAY_PATH)} className={indigoGlassButton}>
            Go to Today
          </button>
        </ButtonRow>
      )}
    </div>
  );
}
