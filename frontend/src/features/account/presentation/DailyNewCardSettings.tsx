import { useMutation, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { deckKeys, libraryKeys, reviewKeys } from '../../../shared/cache/queryKeys';
import { DAILY_NEW_CARDS_ID } from '../../../shared/navigation/paths';
import { DAILY_NEW_CARD_LIMITS, type DailyNewCardLimit } from '../../../shared/product/studyRules';
import { textButton } from '../../../shared/ui/buttonStyles';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { useFirstLoadNotice } from '../../../shared/ui/useFirstLoadNotice';
import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import type { StudySettings } from '../application/account';
import { studySettingsQuery } from '../application/studySettingsQuery';
import { useAccountGateway } from './AccountProvider';

type DailyNewCardSettingsProps = {
  username: string;
  settings: UseQueryResult<StudySettings>;
  describedBy: string;
};

export function DailyNewCardSettings({ username, settings, describedBy }: Readonly<DailyNewCardSettingsProps>) {
  const gateway = useAccountGateway();
  const client = useQueryClient();
  const { queryKey } = studySettingsQuery(gateway, username);
  const [failedSaves, setFailedSaves] = useState(0);
  const save = useMutation({
    mutationFn: (dailyNewCardLimit: DailyNewCardLimit) => gateway.saveStudySettings({ dailyNewCardLimit }),
    // One save at a time, so the server ends with the limit the learner tapped last.
    scope: { id: `study-settings-${username}` },
    onSuccess: async (confirmed) => {
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, confirmed);
      setFailedSaves(0);
      void client.invalidateQueries({ queryKey: reviewKeys.all });
      void client.invalidateQueries({ queryKey: deckKeys.allCardPages(username) });
      void client.invalidateQueries({ queryKey: libraryKeys.cardPagesOf(username) });
    },
  });
  // Runs only for the limit tapped last, so an earlier failure doesn't put its warning under a newer choice.
  const saveLimit = (next: DailyNewCardLimit) =>
    save.mutate(next, { onError: () => setFailedSaves((count) => count + 1) });
  const unconfirmedLimit = save.isPending || save.isError ? save.variables : undefined;
  const limit = unconfirmedLimit ?? settings.data?.dailyNewCardLimit;
  const loading = limit === undefined && settings.isPending;
  const showLoading = useFirstLoadNotice(loading);
  const loadFailed = limit === undefined && settings.errorUpdateCount > 0;
  const failures = loadFailed ? settings.errorUpdateCount : failedSaves;
  const frame = useRef<HTMLDivElement>(null);
  const selectedOption = useRef<HTMLInputElement>(null);
  const retryHeldFocus = useRef(false);
  const requestFocus = useContext(FocusRequestContext);
  const isLinkTarget = useLocation().hash === `#${DAILY_NEW_CARDS_ID}`;

  useLayoutEffect(() => {
    if (isLinkTarget || failures > 0) frame.current?.closest('section')?.scrollIntoView({ block: 'nearest' });
  }, [isLinkTarget, failures]);

  useEffect(() => {
    if (failures > 0 || !retryHeldFocus.current) return;
    retryHeldFocus.current = false;
    if (document.activeElement === document.body) requestFocus(selectedOption.current);
  }, [failures, requestFocus]);

  function tryAgain(button: HTMLButtonElement) {
    retryHeldFocus.current = document.activeElement === button;
    if (limit === undefined) void settings.refetch();
    else saveLimit(limit);
  }

  useToastFeedback('success', save.isSuccess ? 'Daily limit saved.' : null);
  return (
    <div ref={frame}>
      {limit !== undefined && (
        <fieldset
          aria-labelledby={DAILY_NEW_CARDS_ID}
          aria-describedby={describedBy}
          aria-busy={save.isPending}
          className="loading-reveal grid grid-cols-2 gap-2"
        >
          {DAILY_NEW_CARD_LIMITS.map((option) => (
            <label
              key={option}
              className="choice-tile min-h-(--daily-limit-height) flex-wrap content-center items-baseline gap-x-2 px-2 py-1"
            >
              <input
                ref={limit === option ? selectedOption : undefined}
                type="radio"
                name="daily-new-card-limit"
                value={option}
                className="sr-only"
                checked={limit === option}
                onChange={() => saveLimit(option)}
              />
              <strong className="text-title-sm tracking-tight">{option}</strong> <span>per day</span>
            </label>
          ))}
        </fieldset>
      )}
      {failures > 0 && (
        <div className="mt-1 flex flex-wrap items-center px-1 in-[.preference-row]:px-0">
          <ProblemMessage key={failures} className="min-w-0 flex-[1_1_9rem]">
            {loadFailed ? 'Your daily limit couldn’t load.' : 'Couldn’t confirm this change.'}
          </ProblemMessage>
          <FocusKeepingButton
            className={`${textButton} -me-2 ms-auto aria-disabled:text-muted`}
            unavailable={loadFailed ? settings.isFetching : save.isPending}
            onClick={(event) => tryAgain(event.currentTarget)}
          >
            Try again
          </FocusKeepingButton>
        </div>
      )}
      {loading && (
        <div className={loadFailed ? 'sr-only' : 'grid min-h-(--daily-limit-height) items-center'}>
          {showLoading && <LoadingStatus>Loading your daily limit…</LoadingStatus>}
        </div>
      )}
    </div>
  );
}
