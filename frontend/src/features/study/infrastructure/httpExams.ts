import {
  ExamFailure,
  type ExamDraft,
  type ExamFailureReason,
  type ExamGateway,
  type ExamOverview,
} from '../application/exams';
import { EXAMS_PATH } from '../../../shared/http/collectionReadPaths';
import { sameOriginLearnerRead, sameOriginWrite } from '../../../shared/http/sameOriginRequest';

const KNOWN_REASONS = new Set<ExamFailureReason>(['INVALID_DATE', 'DECK_UNAVAILABLE', 'EXAM_LIMIT']);

async function overview(response: Response) {
  if (response.ok) return (await response.json()) as ExamOverview;
  if (response.status === 409 || response.status === 422) {
    const { reason } = (await response.json()) as { reason?: ExamFailureReason };
    if (reason && KNOWN_REASONS.has(reason)) throw new ExamFailure(reason);
  }
  throw new ExamFailure('unknown');
}

function examPath(id: string) {
  return `${EXAMS_PATH}/${encodeURIComponent(id)}`;
}

export const httpExams: ExamGateway = {
  exams: async (username, signal) => overview(await sameOriginLearnerRead(EXAMS_PATH, username, signal)),
  saveExam: async ({ id, ...exam }: ExamDraft) =>
    overview(
      await sameOriginWrite(examPath(id), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...exam, name: exam.name.trim() }),
      }),
    ),
  removeExam: async (id) => overview(await sameOriginWrite(examPath(id), { method: 'DELETE' })),
};
