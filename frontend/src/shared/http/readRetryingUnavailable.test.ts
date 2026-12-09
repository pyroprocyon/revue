import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readRetryingUnavailable } from './readRetryingUnavailable';

function unavailable() {
  return new Response(null, { status: 503, headers: { 'Retry-After': '1' } });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('reads while the database wakes', () => {
  it('repeats a 503 a second later and returns the first other answer', async () => {
    const read = vi
      .fn<() => Promise<Response>>()
      .mockResolvedValueOnce(unavailable())
      .mockResolvedValueOnce(unavailable())
      .mockResolvedValueOnce(Response.json({ signedIn: true }));
    const answer = readRetryingUnavailable(read);
    await vi.advanceTimersByTimeAsync(999);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await answer).status).toBe(200);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('returns the third 503 after two retries', async () => {
    const read = vi.fn(async () => unavailable());
    const answer = readRetryingUnavailable(read);
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await answer).status).toBe(503);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('returns other failures at once', async () => {
    const read = vi.fn(async () => new Response(null, { status: 500 }));
    expect((await readRetryingUnavailable(read)).status).toBe(500);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('stops waiting when the read is cancelled', async () => {
    const controller = new AbortController();
    const read = vi.fn(async () => unavailable());
    const answer = readRetryingUnavailable(read, controller.signal);
    const cancelled = expect(answer).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(500);
    controller.abort();
    await cancelled;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
