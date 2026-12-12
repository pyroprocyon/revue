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
import { dividedSettingSection, SettingActions, SettingHint, SettingTitle } from '../../../shared/ui/SettingLabel';
import {
  destructiveGlassOutlineButton,
  destructiveOutlineButton,
  inlineConfirmationButton,
  neutralGlassOutlineButton,
  secondaryButton,
} from '../../../shared/ui/buttonStyles';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';

export default function SavedReviewerSettings({
  set,
  removal,
  paused,
  pause,
  onClose,
}: Readonly<{
  set: SavedSet;
  removal: ReturnType<typeof useRemoveSetAction>;
  paused: boolean;
  pause: ReturnType<typeof useSetReviewPause>;
  onClose?: () => void;
}>) {
  const heading = useFocusOnMount<HTMLHeadingElement>();
  const previewDescription = useId();
  const confirmingRemoval = removal.state === 'confirming';
  return (
    <>
      <SettingsPaneHeading
        headingRef={heading.ref}
        title="Reviewer settings"
        closeLabel="Close reviewer settings"
        onClose={onClose}
      />
      <div className="@container/settings mt-6">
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
          busy={pause.isPending || removal.state === 'removing'}
          onToggle={() => pause.mutate(!paused)}
        >
          {pause.error && (
            <p role="alert" className="mt-2">
              <InlineWarning>{setReviewPauseProblem(pause.error)}</InlineWarning>
            </p>
          )}
        </ReviewSettings>
        <fieldset disabled={pause.isPending} className={`min-w-0 ${dividedSettingSection}`}>
          {!confirmingRemoval && (
            <>
              <SettingTitle as="h3">Remove from Library</SettingTitle>
              <SettingHint>Your review progress stays saved.</SettingHint>
            </>
          )}
          <RemoveSetAction set={set} action={removal} />
        </fieldset>
      </div>
    </>
  );
}

function RemoveSetAction({ set, action }: Readonly<{ set: SavedSet; action: ReturnType<typeof useRemoveSetAction> }>) {
  const { state, confirmedSet, changeConfirmation, titleId, warningId, focusResult, remove } = action;

  const { search } = useLocation();
  if (state === 'signed-out') return <SessionExpiredRedirect returnTo={LIBRARY_PATH + search} />;
  if (state === 'removing')
    return (
      <SettingActions>
        <button
          type="button"
          className={`${destructiveOutlineButton} disabled:cursor-wait disabled:border-line disabled:text-muted`}
          disabled
        >
          Removing…
        </button>
      </SettingActions>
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
        <InlineConfirmationActions className="mt-3">
          <button
            type="button"
            ref={(element) => focusResult(element, true)}
            className={`${neutralGlassOutlineButton} ${inlineConfirmationButton}`}
            aria-describedby={warningId}
            onClick={() => changeConfirmation('idle')}
          >
            Keep
          </button>
          <button
            type="button"
            className={`${destructiveGlassOutlineButton} ${inlineConfirmationButton}`}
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
      <div className="basis-full">
        <p role="alert">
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
      </div>
    );
  }
  return (
    <SettingActions>
      <button
        type="button"
        ref={focusResult}
        className={destructiveOutlineButton}
        aria-label={`Remove from Library: ${set.title}`}
        onClick={() => changeConfirmation('confirming')}
      >
        <Trash2 aria-hidden="true" className="size-[1.125em] shrink-0" />
        Remove
      </button>
    </SettingActions>
  );
}

function removalError(state: Exclude<RemoveState, 'idle' | 'removing' | 'signed-out'>) {
  if (state === 'expired-form')
    return 'Your sign-in changed in another tab, so this reviewer wasn’t removed. Try again.';
  if (state === 'changed') return 'This reviewer changed in another tab. Check its details before removing it.';
  if (state === 'outdated') return 'Revue changed while this page was open. Reload to check this reviewer.';
  return 'We couldn’t confirm removal. Please try again. Your progress is kept.';
}
