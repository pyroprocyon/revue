import { hashKey, notifyManager, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, type ReactNode } from 'react';
import { reviewKeys } from '../../../shared/cache/queryKeys';
import { untilNextStudyDay } from '../../../shared/product/studyRules';
import { ExamFailure, isSameExam, type ExamDraft, type ExamGateway, type ExamOverview } from '../application/exams';

const SAVED_CHECK_MS = 4_000;

const ExamContext = createContext<ExamGateway | null>(null);

export function ExamProvider({ gateway, children }: Readonly<{ gateway: ExamGateway; children: ReactNode }>) {
  return <ExamContext value={gateway}>{children}</ExamContext>;
}

function useExamGateway() {
  const gateway = useContext(ExamContext);
  if (!gateway) throw new Error('ExamProvider is missing');
  return gateway;
}

/** Today still works without its exams, so a failed read leaves them out until the next visit or refresh. */
export function useExams(username: string) {
  const gateway = useExamGateway();
  return useQuery({
    queryKey: reviewKeys.exams(username),
    queryFn: ({ signal }) => gateway.exams(username, signal),
    retry: false,
    networkMode: 'always',
    refetchOnMount: 'always',
    refetchInterval: untilNextStudyDay,
  });
}

/** The answer to a change carries the exams after it, so only Today's queue, which they reorder, is read again. */
function useExamWrite<Input>(
  username: string,
  write: (gateway: ExamGateway, input: Input) => Promise<ExamOverview>,
  wentThrough: (overview: ExamOverview, input: Input) => boolean,
  onDone: () => void,
) {
  const client = useQueryClient();
  const gateway = useExamGateway();
  const exams = reviewKeys.exams(username);
  const today = { queryKey: reviewKeys.today(username) };
  return useMutation({
    mutationFn: async (input: Input) => {
      try {
        return await write(gateway, input);
      } catch (error) {
        if (error instanceof ExamFailure && error.reason !== 'unknown') throw error;
        // The change may have been saved and only its answer lost.
        // oxlint-disable-next-line revue/browser-support -- Chrome and Edge before 124 name the error differently, and nothing reads the name.
        const timeLimit = AbortSignal.timeout(SAVED_CHECK_MS);
        const overview = await gateway.exams(username, timeLimit).catch(() => null);
        if (overview && wentThrough(overview, input)) return overview;
        throw error;
      }
    },
    onSuccess: async (overview) => {
      await client.cancelQueries(today);
      client.setQueryData(exams, overview);
      void client.invalidateQueries({ ...today, predicate: ({ queryHash }) => queryHash !== hashKey(exams) });
      // Today redraws first, so the closing sheet returns focus to a button that stays.
      notifyManager.schedule(onDone);
    },
    // Today's own read sends a signed-out learner to sign in, and its exams may have changed in another tab.
    onError: () => void client.invalidateQueries(today),
  });
}

export function useSaveExam(username: string, onSaved: () => void) {
  return useExamWrite(
    username,
    (gateway, draft: ExamDraft) => gateway.saveExam(draft),
    ({ exams }, draft) => exams.some((exam) => exam.id === draft.id && isSameExam(draft, exam)),
    onSaved,
  );
}

export function useRemoveExam(username: string, onRemoved: () => void) {
  return useExamWrite(
    username,
    (gateway, id: string) => gateway.removeExam(id),
    ({ exams }, id) => exams.every((exam) => exam.id !== id),
    onRemoved,
  );
}
