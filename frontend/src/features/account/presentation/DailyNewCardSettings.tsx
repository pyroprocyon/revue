import { segmentedControl, segmentedRadioOption } from '../../../shared/ui/SegmentedChoice';
import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, LoaderCircle } from 'lucide-react';
import { useContext, useEffect, useRef, useState } from 'react';
import { deckKeys, libraryKeys, reviewKeys } from '../../../shared/cache/queryKeys';
import { DAILY_NEW_CARDS_ID } from '../../../shared/navigation/paths';
import { DAILY_NEW_CARD_LIMITS, type DailyNewCardLimit } from '../../../shared/product/studyRules';
import { iconButtonSize, indigoGlassFill, secondaryButton } from '../../../shared/ui/buttonStyles';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { useFirstLoadNotice } from '../../../shared/ui/useFirstLoadNotice';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { useActionFrame } from '../../../shared/ui/useActionFrame';
import { useAccountGateway } from './AccountProvider';
import { SettingDisclosure } from './SettingDisclosure';

const saveCircle = `pressable inline-flex ${iconButtonSize} items-center justify-center rounded-full ${indigoGlassFill}`;

type DailyNewCardSettingsProps = { username: string; open: boolean; unavailable: boolean; onPress: () => void };

export function DailyNewCardSettings({ username, open, ...row }: Readonly<DailyNewCardSettingsProps>) {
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
  useActionFrame(optionsFrame, open && limit !== undefined);
  const retryOffered = limit === undefined && settings.errorUpdateCount > 0;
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
  const choiceReady = limit !== undefined && !save.isPending;

  useEffect(() => {
    if (!choiceReady || !restoreOptionFocus.current) return;
    restoreOptionFocus.current = false;
    if (document.activeElement === document.body) requestFocus(selectedOption.current);
  }, [choiceReady, requestFocus]);

  let value: string | undefined;
  if (save.isError) value = 'Not confirmed';
  else if (confirmedLimit !== undefined) value = `${confirmedLimit} per day`;
  else if (settings.isError) value = 'Couldn’t load';
  else if (showLoading) value = 'Loading…';

  useToastFeedback('success', save.isSuccess ? 'Daily limit saved.' : null);
  useToastFeedback('error', save.isError ? 'Couldn’t confirm your daily limit. Try saving again.' : null);
  return (
    <SettingDisclosure
      {...row}
      open={open}
      icon={Copy}
      label="Daily new cards"
      labelId={DAILY_NEW_CARDS_ID}
      value={value}
      valueIsProblem={save.isError || (settings.isError && confirmedLimit === undefined)}
      hint="For all your decks and reviewers."
      hintId="daily-new-cards-scope"
    >
      {limit !== undefined && (
        <form
          className="loading-reveal flex w-full flex-wrap items-center justify-end gap-2"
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
            aria-labelledby={DAILY_NEW_CARDS_ID}
            aria-describedby="daily-new-cards-scope"
            className={`${segmentedControl} grid min-w-0 max-w-full flex-[1_1_14rem] grid-cols-[repeat(auto-fit,minmax(min(100%,6.75rem),1fr))] @max-[40rem]/workspace:basis-[min(100%,12rem)] @max-[40rem]/workspace:grid-cols-[repeat(auto-fit,minmax(min(100%,5.5rem),1fr))]`}
            disabled={save.isPending}
          >
            {DAILY_NEW_CARD_LIMITS.map((option) => (
              <label key={option} className={segmentedRadioOption}>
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
                <span className="min-w-0 wrap-anywhere">{option} per day</span>
              </label>
            ))}
          </fieldset>
          {showSave && (
            <button ref={saveButton} type="submit" aria-disabled={save.isPending} className={saveCircle}>
              <span className="sr-only">{save.isPending ? 'Saving…' : 'Save'}</span>
              {save.isPending ? (
                <LoaderCircle aria-hidden="true" className="size-5 shrink-0 motion-safe:animate-spin" />
              ) : (
                <Check aria-hidden="true" className="size-5 shrink-0" />
              )}
            </button>
          )}
        </form>
      )}
      {retryOffered && (
        <button
          type="button"
          className={`${secondaryButton} w-full @min-[34rem]:w-auto @min-[34rem]:justify-self-end`}
          aria-disabled={settings.isFetching}
          onClick={(event) => {
            if (settings.isFetching) return;
            restoreOptionFocus.current = event.currentTarget === document.activeElement;
            void settings.refetch();
          }}
        >
          Try loading the limit again
        </button>
      )}
      {retryOffered && showLoading && <LoadingStatus className="sr-only">Loading your daily limit…</LoadingStatus>}
      {loading && !retryOffered && (
        <div className="grid min-h-14 items-center">
          {showLoading && <LoadingStatus>Loading your daily limit…</LoadingStatus>}
        </div>
      )}
    </SettingDisclosure>
  );
}
