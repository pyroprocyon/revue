import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { BookOpen, ChevronRight, Trash2 } from 'lucide-react';
import { useId } from 'react';
import { Link, useLocation } from 'react-router';
import type { SavedSet } from '../application/library';
import { SettingsPaneHeading } from './CardBrowserParts';
import type { RemoveState, useRemoveSetAction } from './RemoveSetAction';
import { ReviewSettings } from './ReviewSettings';
import { setReviewPauseProblem, type useSetReviewPause } from './useSetReviewPause';
import { LinkedRowText } from './CollectionPreviewParts';
import { LIBRARY_PATH, setPath } from '../../../shared/navigation/paths';
import { OPENED_FROM_LIBRARY } from '../../../shared/navigation/routeState';
import { reloadPage } from '../../../shared/navigation/pageLoads';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { InlineWarning } from '../../../shared/ui/InlineWarning';
import { InlineConfirmationActions, InlineConfirmationHeading } from '../../../shared/ui/InlineConfirmation';
import { SettingActions } from '../../../shared/ui/SettingLabel';
import { SettingDangerRow, SettingGroup } from '../../../shared/ui/SettingSwitch';
import {
  destructiveChoiceButton,
  destructiveOutlineButton,
  keepChoiceButton,
  secondaryButton,
} from '../../../shared/ui/buttonStyles';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';

export default function SavedReviewerSettings({
  headingId,
  inSheet = false,
  set,
  removal,
  paused,
  pause,
  onClose,
}: Readonly<{
  headingId?: string;
  inSheet?: boolean;
  set: SavedSet;
  removal: ReturnType<typeof useRemoveSetAction>;
  paused: boolean;
  pause: ReturnType<typeof useSetReviewPause>;
  onClose?: () => void;
}>) {
  const heading = useFocusOnMount<HTMLHeadingElement>();
  const previewDescription = useId();
  return (
    <>
      <SettingsPaneHeading
        id={headingId}
        inSheet={inSheet}
        headingRef={heading.ref}
        title="Reviewer settings"
        closeLabel="Close reviewer settings"
        onClose={onClose}
      />
      <div className="@container/settings mt-3">
        {!set.retired && (
          <Link
            className="pressable grid min-h-target grid-cols-[minmax(0,1fr)_auto] items-center gap-[min(0.625rem,10px)] rounded-control border border-saved-set/20 bg-saved-set-soft/60 px-[min(0.75rem,12px)] py-3 text-saved-set @min-[14rem]/settings:grid-cols-[auto_minmax(0,1fr)_auto]"
            to={setPath(set.setKey)}
            state={OPENED_FROM_LIBRARY}
            aria-label={`Public preview: ${set.title}`}
            aria-describedby={previewDescription}
          >
            <span className="hidden size-[min(2.25rem,36px)] place-items-center rounded-inset bg-saved-set-soft @min-[14rem]/settings:grid">
              <BookOpen aria-hidden="true" className="size-[min(1.125rem,20px)]" />
            </span>
            <LinkedRowText
              settings
              title="Public preview"
              description="Open the shareable page for this reviewer."
              descriptionId={previewDescription}
            />
            <ChevronRight aria-hidden="true" className="size-[min(1rem,20px)]" />
          </Link>
        )}
        <ReviewSettings
          collection="reviewer"
          paused={paused}
          saving={pause.isPending}
          locked={removal.state === 'removing'}
          onToggle={() => pause.mutate(!paused)}
        >
          {pause.error && (
            <p role="alert" className="mt-2">
              <InlineWarning>{setReviewPauseProblem(pause.error)}</InlineWarning>
            </p>
          )}
        </ReviewSettings>
        <SettingGroup>
          <fieldset disabled={pause.isPending} className="min-w-0">
            <RemoveSetAction action={removal} />
          </fieldset>
        </SettingGroup>
      </div>
    </>
  );
}

function RemoveSetAction({ action }: Readonly<{ action: ReturnType<typeof useRemoveSetAction> }>) {
  const { state, confirmedSet, changeConfirmation, titleId, warningId, focusResult, focusWhileRemoving, remove } =
    action;

  const { search } = useLocation();
  if (state === 'signed-out') return <SessionExpiredRedirect returnTo={LIBRARY_PATH + search} />;
  const title = (
    <InlineConfirmationHeading titleId={titleId} title="Remove from Library">
      Your review progress stays saved.
    </InlineConfirmationHeading>
  );
  if (state === 'removing')
    return (
      <section aria-labelledby={titleId}>
        {title}
        <SettingActions>
          <FocusKeepingButton
            ref={focusWhileRemoving}
            className={`${destructiveOutlineButton} aria-disabled:cursor-wait aria-disabled:border-line aria-disabled:text-muted`}
            unavailable
          >
            Removing…
          </FocusKeepingButton>
        </SettingActions>
      </section>
    );
  if (state === 'confirming' && confirmedSet)
    return (
      <section aria-labelledby={titleId}>
        <InlineConfirmationHeading
          titleId={titleId}
          descriptionId={warningId}
          title="Remove from Library?"
          descriptionClassName="mt-1 max-w-[46ch] text-support"
        >
          {confirmedSet.retired && 'This reviewer is no longer offered. '}
          {!confirmedSet.retired && !confirmedSet.saveAllowed && 'This reviewer is for practice only. '}
          Your progress is kept.{' '}
          {confirmedSet.retired || !confirmedSet.saveAllowed
            ? 'If you remove it, you won’t be able to save it again.'
            : 'You can save this reviewer again from its page.'}
        </InlineConfirmationHeading>
        <InlineConfirmationActions className="mt-3" endAligned>
          <button
            type="button"
            ref={(element) => focusResult(element, true)}
            className={keepChoiceButton}
            aria-describedby={warningId}
            onClick={() => changeConfirmation('idle')}
          >
            Keep
          </button>
          <button
            type="button"
            className={destructiveChoiceButton}
            aria-describedby={warningId}
            onClick={(event) => void remove(event.currentTarget)}
          >
            <Trash2 aria-hidden="true" className="size-[1.125em] shrink-0" />
            Remove
          </button>
        </InlineConfirmationActions>
      </section>
    );
  if (state !== 'idle') {
    const defaultLabel = state === 'outdated' ? 'Reload Revue' : 'Try removing again';
    return (
      <section aria-labelledby={titleId}>
        {title}
        <p role="alert" className="mt-2">
          <InlineWarning>{removalError(state)}</InlineWarning>
        </p>
        <SettingActions>
          <button
            type="button"
            ref={focusResult}
            className={`${secondaryButton} min-w-0 max-w-full wrap-anywhere`}
            onClick={(event) => {
              if (state === 'outdated') reloadPage();
              else if (state === 'changed') changeConfirmation('idle');
              else void remove(event.currentTarget);
            }}
          >
            {state === 'changed' ? 'Back to reviewer' : defaultLabel}
          </button>
        </SettingActions>
      </section>
    );
  }
  return (
    <SettingDangerRow
      ref={focusResult}
      titleId={titleId}
      label="Remove from Library"
      hint="Your review progress stays saved."
      onClick={() => changeConfirmation('confirming')}
    />
  );
}

function removalError(state: Exclude<RemoveState, 'idle' | 'removing' | 'signed-out'>) {
  if (state === 'expired-form')
    return 'Your sign-in changed in another tab, so this reviewer wasn’t removed. Try again.';
  if (state === 'changed') return 'This reviewer changed in another tab. Check its details before removing it.';
  if (state === 'outdated') return 'Revue changed while this page was open. Reload to check this reviewer.';
  return 'We couldn’t confirm removal. Please try again. Your progress is kept.';
}
