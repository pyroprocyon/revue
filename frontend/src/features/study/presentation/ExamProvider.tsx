import {
  notifyManager,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryOptions,
} from '@tanstack/react-query';
import { createContext, useContext, useEffect, useEffectEvent, type ReactNode } from 'react';
import { reviewKeys } from '../../../shared/cache/queryKeys';
import { untilNextStudyDay } from '../../../shared/product/studyRules';
import { toast } from '../../../shared/ui/toast';
import {
  ExamFailure,
  holdsAnswer,
  isSameExam,
  type Exam,
  type ExamDraft,
  type ExamGateway,
  type ExamOverview,
  type ExamResultDraft,
} from '../application/exams';

const SAVED_CHECK_MS = 4_000;
const EARLY_ACES_LAST_MS = 30_000;

const ExamContext = createContext<ExamGateway | null>(null);

export function ExamProvider({ gateway, children }: Readonly<{ gateway: ExamGateway; children: ReactNode }>) {
  return <ExamContext value={gateway}>{children}</ExamContext>;
}

function useExamGateway() {
  const gateway = useContext(ExamContext);
  if (!gateway) throw new Error('ExamProvider is missing');
  return gateway;
}

/** Today still works without its exams, so a failed read shows no error. */
export function useExams(username: string) {
  return useExamsRead(username, { refetchOnMount: 'always' });
}

/**
 * Starts the read before the content that shows the exams, which gets them from `useStartedExamsRead`. Returns whether
 * a read has finished, even by failing.
 */
export function useStartExamsRead(username: string, enabled = true) {
  return useExamsRead(username, { enabled, refetchOnMount: 'always', notifyOnChangeProps: ['isFetched'] }).isFetched;
}

/** For content inside a page that calls `useStartExamsRead`. It reads again only when the page's read failed. */
export function useStartedExamsRead(username: string, enabled = true) {
  return useExamsRead(username, { enabled, refetchOnMount: false });
}

function useExamsRead(
  username: string,
  options: Pick<UseQueryOptions<ExamOverview>, 'enabled' | 'refetchOnMount' | 'notifyOnChangeProps'>,
) {
  const gateway = useExamGateway();
  return useQuery({
    queryKey: reviewKeys.exams(username),
    queryFn: ({ signal }) => gateway.exams(username, signal),
    retry: false,
    networkMode: 'always',
    refetchInterval: untilNextStudyDay,
    ...options,
  });
}

function examAcesQuery(gateway: ExamGateway, username: string, exam: Exam) {
  return queryOptions({
    queryKey: reviewKeys.examAces(username, exam),
    queryFn: ({ signal }) => gateway.examAces(username, exam.id, signal),
    retry: false,
    networkMode: 'always',
    staleTime: EARLY_ACES_LAST_MS,
  });
}

/** Reads an exam's Keepers and Aces before its sheet opens, so the sheet doesn't grow under the learner's finger. */
export function useEarlyExamAces(username: string, exam: Exam | undefined) {
  const client = useQueryClient();
  const gateway = useExamGateway();
  useEffect(() => {
    if (exam) client.query(examAcesQuery(gateway, username, exam)).catch(() => undefined);
  }, [client, gateway, username, exam]);
}

export function useExamAces(username: string, exam: Exam, onChangedElsewhere: () => void) {
  const client = useQueryClient();
  const aces = useQuery({ ...examAcesQuery(useExamGateway(), username, exam), refetchInterval: untilNextStudyDay });
  const changedElsewhere = isChangedElsewhere(aces.error);
  const leave = useEffectEvent(() => {
    void client.invalidateQueries({ queryKey: reviewKeys.today(username) });
    onChangedElsewhere();
    showChangedElsewhere();
  });
  useEffect(() => {
    if (changedElsewhere) leave();
  }, [changedElsewhere]);
  return aces;
}

type ExamWrite<Input> = Readonly<{
  write: (gateway: ExamGateway, input: Input) => Promise<ExamOverview>;
  wentThrough: (overview: ExamOverview, input: Input) => boolean;
  /** An exam's date and decks decide the order of Today's queue. Its result doesn't. */
  reordersQueue: boolean;
  onDone: (overview: ExamOverview, input: Input) => void;
  /** Runs after another device changed this exam and the exams were read again. */
  onChangedElsewhere?: () => void;
}>;

function isChangedElsewhere(error: unknown) {
  return error instanceof ExamFailure && error.reason === 'EXAM_CHANGED';
}

function showChangedElsewhere() {
  toast.show({ tone: 'error', title: 'This quiz or exam changed on another device.' });
}

/** Another device's change is reported in a toast, because it removes the card or closes the sheet. */
export function writeUnconfirmed(error: Error | null): error is Error {
  return error !== null && !isChangedElsewhere(error);
}

/** The answer to a change carries the exams after it, so at most Today's queue is read again. */
export function useExamWrite<Input>(
  username: string,
  { write, wentThrough, reordersQueue, onDone, onChangedElsewhere }: ExamWrite<Input>,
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
        const answerLost = !(error instanceof ExamFailure) || error.reason === 'unknown';
        const changedElsewhere = isChangedElsewhere(error);
        if (!answerLost && !changedElsewhere) throw error;
        // oxlint-disable-next-line revue/browser-support -- Chrome and Edge before 124 name the error differently, and nothing reads the name.
        const timeLimit = AbortSignal.timeout(SAVED_CHECK_MS);
        const overview = await gateway.exams(username, timeLimit).catch(() => null);
        // The change may have been saved and only its answer lost.
        if (overview && answerLost && wentThrough(overview, input)) return overview;
        if (overview && changedElsewhere) client.setQueryData(exams, overview);
        throw error;
      }
    },
    onSuccess: async (overview, input) => {
      await client.cancelQueries({ queryKey: reordersQueue ? today.queryKey : exams });
      client.setQueryData(exams, overview);
      if (reordersQueue) {
        void client.invalidateQueries(reviewKeys.todayQueues(username));
      }
      // Today redraws first, so the closing sheet returns focus to a button that stays.
      notifyManager.schedule(() => onDone(overview, input));
    },
    onError: (error) => {
      // Today's own read sends a signed-out learner to sign in, and its exams may have changed in another tab.
      void client.invalidateQueries(today);
      if (!isChangedElsewhere(error)) return;
      notifyManager.schedule(() => {
        onChangedElsewhere?.();
        showChangedElsewhere();
      });
    },
  });
}

export function useSaveExam(username: string, onSaved: () => void, onChangedElsewhere?: () => void) {
  return useExamWrite(username, {
    write: (gateway, draft: ExamDraft) => gateway.saveExam(draft),
    wentThrough: ({ exams }, draft) => exams.some((exam) => exam.id === draft.id && isSameExam(draft, exam)),
    reordersQueue: true,
    onDone: onSaved,
    onChangedElsewhere,
  });
}

export function useRemoveExam(username: string, onRemoved: () => void) {
  return useExamWrite(username, {
    write: (gateway, id: string) => gateway.removeExam(id),
    wentThrough: ({ exams }, id) => exams.every((exam) => exam.id !== id),
    reordersQueue: true,
    onDone: onRemoved,
  });
}

type ResultInput = Readonly<{ id: string; draft: ExamResultDraft }>;
export type ResultWriteCallbacks = Readonly<{ onDone?: () => void; onChangedElsewhere?: () => void }>;

export function useSaveExamResult(username: string, { onDone, onChangedElsewhere }: ResultWriteCallbacks) {
  return useExamWrite(username, {
    write: (gateway, { id, draft }: ResultInput) => gateway.saveResult(id, draft),
    wentThrough: ({ exams }, { id, draft }) => exams.some((exam) => exam.id === id && holdsAnswer(exam.result, draft)),
    reordersQueue: false,
    onDone: () => onDone?.(),
    onChangedElsewhere,
  });
}

export function useRemoveExamResult(username: string, { onDone, onChangedElsewhere }: ResultWriteCallbacks) {
  return useExamWrite(username, {
    write: (gateway, id: string) => gateway.removeResult(id),
    wentThrough: ({ exams }, id) => exams.some((exam) => exam.id === id && exam.result === null),
    reordersQueue: false,
    onDone: () => onDone?.(),
    onChangedElsewhere,
  });
}

export function useAskExamLater(
  username: string,
  onDone: (overview: ExamOverview, id: string) => void,
  onChangedElsewhere: () => void,
) {
  return useExamWrite(username, {
    write: (gateway, id: string) => gateway.askLater(id),
    wentThrough: ({ exams, today }, id) => exams.some((exam) => exam.id === id && (exam.askAfter ?? '') > today),
    reordersQueue: false,
    onDone,
    onChangedElsewhere,
  });
}
