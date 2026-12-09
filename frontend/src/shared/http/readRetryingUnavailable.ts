const UNAVAILABLE_RETRIES = 2;
const UNAVAILABLE_RETRY_DELAY_MS = 1_000;

/**
 * Repeats a read that the server answered with 503 and Retry-After: 1, which it does while its database wakes after
 * an idle period. Pass only reads that are safe to repeat.
 */
export function readRetryingUnavailable(read: () => Promise<Response>, signal?: AbortSignal): Promise<Response> {
  return readWithRetries(read, UNAVAILABLE_RETRIES, signal);
}

async function readWithRetries(
  read: () => Promise<Response>,
  retriesLeft: number,
  signal?: AbortSignal,
): Promise<Response> {
  const response = await read();
  if (response.status !== 503 || retriesLeft === 0) return response;
  await pause(UNAVAILABLE_RETRY_DELAY_MS, signal);
  return readWithRetries(read, retriesLeft - 1, signal);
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
