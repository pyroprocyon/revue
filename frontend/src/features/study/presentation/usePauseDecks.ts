import { useQueryClient } from '@tanstack/react-query';
import { deckKeys, libraryKeys, reviewKeys } from '../../../shared/cache/queryKeys';
import { toast } from '../../../shared/ui/toast';
import type { ExamChoice } from '../application/exams';
import { useExamWrite, type ResultWriteCallbacks } from './ExamProvider';
import { pauseNotice } from './pausePresentation';

/** Empty `paused` keeps every offered deck in Today. */
type PauseInput = Readonly<{ id: string; offered: readonly ExamChoice[]; paused: readonly ExamChoice[] }>;

export function usePauseDecks(username: string, { onDone, onChangedElsewhere }: ResultWriteCallbacks) {
  const client = useQueryClient();
  return useExamWrite(username, {
    write: (gateway, { id, paused }: PauseInput) =>
      gateway.pauseDecks(
        id,
        paused.map((deck) => deck.id),
      ),
    wentThrough: ({ exams, choices }, { id, paused }) =>
      exams.some((exam) => exam.id === id && exam.pauseAnswered) &&
      paused.every((deck) => choices.some((choice) => choice.id === deck.id && choice.paused)),
    reordersQueue: false,
    onDone: (_, { offered, paused }) => {
      if (paused.length > 0) {
        void client.invalidateQueries(reviewKeys.todayQueues(username));
        for (const queryKey of [
          deckKeys.list(username),
          deckKeys.allCardPages(username),
          libraryKeys.listsOf(username),
          libraryKeys.detailsOf(username),
          libraryKeys.cardPagesOf(username),
        ])
          void client.invalidateQueries({ queryKey });
      }
      toast.show({ tone: 'success', ...pauseNotice(offered, paused) });
      onDone?.();
    },
    onChangedElsewhere,
  });
}
