import {
  ExamFailure,
  type ExamDraft,
  type ExamFailureReason,
  type ExamGateway,
  type ExamOverview,
} from '../application/exams';
import type { ExamAces } from '../application/examAces';
import { EXAMS_PATH } from '../../../shared/http/collectionReadPaths';
import { sameOriginLearnerRead, sameOriginWrite } from '../../../shared/http/sameOriginRequest';

const KNOWN_REASONS = new Set<ExamFailureReason>([
  'INVALID_DATE',
  'INVALID_RESULT',
  'DECK_UNAVAILABLE',
  'EXAM_LIMIT',
  'EXAM_CHANGED',
]);

async function readAnswer<Answer>(response: Response) {
  if (response.ok) return (await response.json()) as Answer;
  if (response.status === 409 || response.status === 422) {
    const { reason } = (await response.json()) as { reason?: ExamFailureReason };
    if (reason && KNOWN_REASONS.has(reason)) throw new ExamFailure(reason);
  }
  throw new ExamFailure('unknown');
}

function overview(response: Response) {
  return readAnswer<ExamOverview>(response);
}

function examPath(id: string) {
  return `${EXAMS_PATH}/${encodeURIComponent(id)}`;
}

function putJson(body: object) {
  return { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

export const httpExams: ExamGateway = {
  exams: async (username, signal) => overview(await sameOriginLearnerRead(EXAMS_PATH, username, signal)),
  examAces: async (username, id, signal) =>
    readAnswer<ExamAces>(await sameOriginLearnerRead(`${examPath(id)}/aces`, username, signal)),
  saveExam: async ({ id, name, date, type, covers }: ExamDraft) =>
    overview(await sameOriginWrite(examPath(id), putJson({ name: name.trim(), date, type, covers }))),
  removeExam: async (id) => overview(await sameOriginWrite(examPath(id), { method: 'DELETE' })),
  saveResult: async (id, result) => overview(await sameOriginWrite(`${examPath(id)}/result`, putJson(result))),
  removeResult: async (id) => overview(await sameOriginWrite(`${examPath(id)}/result`, { method: 'DELETE' })),
  askLater: async (id) => overview(await sameOriginWrite(`${examPath(id)}/ask-later`, { method: 'PUT' })),
  pauseDecks: async (id, decks) => overview(await sameOriginWrite(`${examPath(id)}/paused-decks`, putJson({ decks }))),
};
