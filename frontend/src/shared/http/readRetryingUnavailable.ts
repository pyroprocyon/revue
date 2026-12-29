import { startupRequestTime } from './collectionStartup';

const UNAVAILABLE_RETRIES = 3;
const MIN_TIME_BETWEEN_READS_MS = 1_000;

/**
 * Repeats a request answered with 503, as the server does while its database wakes after an idle period. The server has
 * usually waited two seconds for the database by then, so the next read starts at once. A faster 503, as during a
 * deploy, waits until a second after the last read began. Pass only requests that are safe to repeat. `isWaking` tells
 * that answer from a 503 with another cause.
 */
export function readRetryingUnavailable(
  read: () => Promise<Response>,
  signal?: AbortSignal,
  isWaking: (response: Response) => boolean | Promise<boolean> = ({ status }) => status === 503,
): Promise<Response> {
  return readWithRetries({ read, signal, isWaking }, UNAVAILABLE_RETRIES);
}

async function readWithRetries(
  request: {
    read: () => Promise<Response>;
    signal: AbortSignal | undefined;
    isWaking: (response: Response) => boolean | Promise<boolean>;
  },
  retriesLeft: number,
): Promise<Response> {
  const askedAt = Date.now();
  const response = await request.read();
  if (retriesLeft === 0 || !(await request.isWaking(response))) return response;
  const waited = Math.max(0, Date.now() - (startupRequestTime(response) ?? askedAt));
  if (waited < MIN_TIME_BETWEEN_READS_MS) await pause(MIN_TIME_BETWEEN_READS_MS - waited, request.signal);
  return readWithRetries(request, retriesLeft - 1);
}

function pause(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const stop = () => {
      clearTimeout(timer);
      reject(signal?.reason as Error);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, milliseconds);
    signal?.addEventListener('abort', stop, { once: true });
  });
}
