import type { Aces } from '../application/aces';
import {
  ReviewFailure,
  type ReviewGateway,
  type ReviewResult,
  type StudyCard,
  type StudyQueue,
} from '../application/reviews';
import { ACES_READ_PATH, studyQueuePath } from '../../../shared/http/collectionReadPaths';
import { startupRequestTime } from '../../../shared/http/collectionStartup';
import { prepareCsrfToken, sameOriginLearnerRead, sameOriginWrite } from '../../../shared/http/sameOriginRequest';

async function checked(response: Response) {
  if (response.status === 401) throw new ReviewFailure('signed-out');
  if (response.status === 403) throw new ReviewFailure('expired-form');
  if (response.status === 404) throw new ReviewFailure('unavailable');
  if (response.status === 409 || response.status === 422) {
    const problem = (await response.json()) as { reason?: string; card?: StudyCard };
    throw new ReviewFailure(response.status === 409 ? 'conflict' : 'invalid', problem.reason, problem.card);
  }
  if (!response.ok) throw new ReviewFailure('unknown');
  return response;
}

export const httpReviews: ReviewGateway = {
  prepareRating: prepareCsrfToken,
  async aces(username, signal) {
    const response = await checked(await sameOriginLearnerRead(ACES_READ_PATH, username, signal));
    return (await response.json()) as Aces;
  },
  async queue(username, selection, summaryOnly, pausedTopic) {
    const appRequestedAt = Date.now();
    const path = studyQueuePath(selection, summaryOnly, pausedTopic);
    const response = await checked(await sameOriginLearnerRead(path, username));
    const queue = (await response.json()) as StudyQueue;
    const { recoveryRefreshAfterMs } = queue;
    if (recoveryRefreshAfterMs == null) return queue;
    const elapsed = Date.now() - (startupRequestTime(response) ?? appRequestedAt);
    return { ...queue, recoveryRefreshAfterMs: Math.max(0, recoveryRefreshAfterMs - elapsed) };
  },
  async rate(cardId, input) {
    try {
      const response = await checked(
        await sameOriginWrite(`/api/v1/reviews/${encodeURIComponent(cardId)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        }),
      );
      const result = (await response.json()) as ReviewResult;
      if (
        result.requestId !== input.requestId ||
        result.cardId !== cardId ||
        result.scheduleVersion !== input.expectedVersion + 1
      ) {
        throw new ReviewFailure('unknown');
      }
      return result;
    } catch (error) {
      if (error instanceof ReviewFailure) throw error;
      throw new ReviewFailure('unknown');
    }
  },
};
