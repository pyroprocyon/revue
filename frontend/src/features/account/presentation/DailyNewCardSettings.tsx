import { segmentedControl } from '../../../shared/ui/SegmentedChoice';
import { SettingHint, SettingTitle } from '../../../shared/ui/SettingLabel';
import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, LoaderCircle } from 'lucide-react';
import { useContext, useEffect, useRef, useState } from 'react';
import { deckKeys, libraryKeys, reviewKeys } from '../../../shared/cache/queryKeys';
import { DAILY_NEW_CARD_LIMITS, type DailyNewCardLimit } from '../../../shared/product/studyRules';
import { secondaryButton } from '../../../shared/ui/buttonStyles';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { useFirstLoadNotice } from '../../../shared/ui/useFirstLoadNotice';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { useActionFrame } from '../../../shared/ui/useActionFrame';
import { useAccountGateway } from './AccountProvider';

const saveBar =
  'daily-new-cards-save inline-flex min-h-12 min-w-0 items-center justify-center rounded-full px-4 py-2 text-center text-label font-semibold wrap-anywhere @max-[40rem]/workspace:size-12 @max-[40rem]/workspace:p-0';

export function DailyNewCardSettings({ username }: Readonly<{ username: string }>) {
  const gateway = useAccountGateway();
  const client = useQueryClient();
  const queryKey = ['study-settings', username] as const;
  const settings = useQuery({
    queryKey,
    queryFn: ({ signal }) => gateway.studySettings(signal),
    retry: false,
  });
  const [draft, setDraft] = useState<DailyNewCardLimit>();
  const confirmedLimit = settings.data?.dailyNewCardLimit;
  const limit = draft ?? confirmedLimit;
  const optionsFrame = useRef<HTMLFieldSetElement>(null);
  useActionFrame(optionsFrame, limit !== undefined);
  const loading = limit === undefined && settings.isPending;
  const showLoading = useFirstLoadNotice(loading);
  const saveButton = useRef<HTMLButtonElement>(null);
  const selectedOption = useRef<HTMLInputElement>(null);
  const restoreOptionFocus = useRef(false);
  const requestFocus = useContext(FocusRequestContext);
  const save = useMutation({
    mutationFn: (dailyNewCardLimit: DailyNewCardLimit) => gateway.saveStudySettings({ dailyNewCardLimit }),
    onSuccess: async (confirmed) => {
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, confirmed);
      setDraft(undefined);
      void client.invalidateQueries({ queryKey: reviewKeys.all });
      void client.invalidateQueries({ queryKey: deckKeys.allCardPages(username) });
      void client.invalidateQueries({ queryKey: libraryKeys.cardPagesOf(username) });
    },
  });
  const canSave = limit !== undefined && (limit !== confirmedLimit || save.isError);
  const showSave = canSave || save.isPending;

  useEffect(() => {
    if (!save.isSuccess || !restoreOptionFocus.current) return;
    restoreOptionFocus.current = false;
    if (document.activeElement === document.body) requestFocus(selectedOption.current);
  }, [requestFocus, save.isSuccess]);

  const limitSlot = 'mt-3.5 min-w-0 @min-[36rem]:mt-0 @min-[36rem]:w-full @min-[36rem]:justify-self-end';
  const limitWidth = showSave ? '@min-[36rem]:max-w-84' : '@min-[36rem]:max-w-64';
  const columns = showSave ? '@min-[36rem]:grid-cols-[minmax(0,1fr)_minmax(19rem,1.25fr)]' : '@min-[36rem]:grid-cols-2';
  let loadFeedback;
  if (loading) {
    loadFeedback = (
      <div className={`${limitSlot} ${limitWidth} grid min-h-14 items-center`}>
        {showLoading && <LoadingStatus>Loading your daily limit…</LoadingStatus>}
      </div>
    );
  } else if (settings.isError) {
    loadFeedback = (
      <button type="button" className={`${secondaryButton} mt-3`} onClick={() => void settings.refetch()}>
        Try loading the limit again
      </button>
    );
  }

  useToastFeedback('success', save.isSuccess ? 'Daily limit saved.' : null);
  useToastFeedback('error', save.isError ? 'Couldn’t confirm your daily limit. Try saving again.' : null);
  return (
    <section
      className={`p-4 sm:p-5 @min-[36rem]:grid @min-[36rem]:items-center @min-[36rem]:gap-5 ${columns}`}
      aria-labelledby="daily-new-cards-label"
    >
      <div>
        <SettingTitle id="daily-new-cards-label" prominent>
          Daily new cards
        </SettingTitle>
        <SettingHint id="daily-new-cards-scope">Shared across your decks and saved reviewers.</SettingHint>
      </div>
      {limit !== undefined ? (
        <form
          className={`${limitSlot} ${limitWidth} loading-reveal flex flex-wrap items-center justify-end gap-2`}
          aria-busy={save.isPending}
          onSubmit={(event) => {
            event.preventDefault();
            if (!canSave || save.isPending) return;
            restoreOptionFocus.current = saveButton.current === document.activeElement;
            save.mutate(limit);
          }}
        >
          <fieldset
            ref={optionsFrame}
            aria-labelledby="daily-new-cards-label"
            aria-describedby="daily-new-cards-scope"
            className={`${segmentedControl} grid min-w-0 max-w-full flex-[1_1_14rem] grid-cols-[repeat(auto-fit,minmax(min(100%,6.75rem),1fr))] @max-[40rem]/workspace:basis-[min(100%,12rem)] @max-[40rem]/workspace:grid-cols-[repeat(auto-fit,minmax(min(100%,5.5rem),1fr))]`}
            disabled={save.isPending}
          >
            {DAILY_NEW_CARD_LIMITS.map((option) => (
              <label
                key={option}
                className="daily-new-card-option relative flex min-h-12 min-w-0 cursor-pointer items-center justify-center gap-1.5 px-2 py-1.5 text-center text-label font-semibold has-disabled:cursor-wait"
              >
                <input
                  ref={limit === option ? selectedOption : undefined}
                  type="radio"
                  name="daily-new-card-limit"
                  value={option}
                  className="sr-only"
                  checked={limit === option}
                  onChange={() => {
                    setDraft(option === confirmedLimit && !save.isError ? undefined : option);
                    if (save.isSuccess) save.reset();
                  }}
                />
                {limit === option && <Check aria-hidden="true" className="size-4 shrink-0" />}
                <span className="min-w-0 wrap-anywhere">{option} per day</span>
              </label>
            ))}
          </fieldset>
          {showSave && (
            <button
              ref={saveButton}
              type="submit"
              aria-disabled={save.isPending}
              className={`${saveBar} pressable tonal-control-gradient max-w-full flex-none bg-accent-soft text-accent-strong @max-[40rem]/workspace:bg-accent @max-[40rem]/workspace:text-on-accent aria-disabled:bg-subtle aria-disabled:text-muted`}
            >
              <span className="@max-[40rem]/workspace:sr-only">{save.isPending ? 'Saving…' : 'Save'}</span>
              {save.isPending ? (
                <LoaderCircle
                  aria-hidden="true"
                  className="hidden size-5 shrink-0 motion-safe:animate-spin @max-[40rem]/workspace:block"
                />
              ) : (
                <Check aria-hidden="true" className="hidden size-5 shrink-0 @max-[40rem]/workspace:block" />
              )}
            </button>
          )}
        </form>
      ) : (
        loadFeedback
      )}
    </section>
  );
}
