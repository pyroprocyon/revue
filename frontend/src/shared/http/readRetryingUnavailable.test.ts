import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readRetryingUnavailable } from './readRetryingUnavailable';

const SERVER_WAIT_FOR_DATABASE_MS = 2_000;

function unavailable() {
  return new Response(null, { status: 503, headers: { 'Retry-After': '1' } });
}

async function unavailableAfterServerWait() {
  await new Promise((resolve) => setTimeout(resolve, SERVER_WAIT_FOR_DATABASE_MS));
  return unavailable();
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  delete window.revueStartupRequestTimes;
});

describe('reads while the database wakes', () => {
  it('repeats at once when the server already waited for the database', async () => {
    const read = vi
      .fn<() => Promise<Response>>()
      .mockImplementationOnce(unavailableAfterServerWait)
      .mockResolvedValueOnce(Response.json({ signedIn: true }));
    const answer = readRetryingUnavailable(read);
    await vi.advanceTimersByTimeAsync(SERVER_WAIT_FOR_DATABASE_MS);
    expect(read).toHaveBeenCalledTimes(2);
    expect((await answer).status).toBe(200);
  });

  it('counts the time since the page head sent the read, before the app took it over', async () => {
    const early = unavailable();
    window.revueStartupRequestTimes = new WeakMap([[early, Date.now() - SERVER_WAIT_FOR_DATABASE_MS]]);
    const read = vi
      .fn<() => Promise<Response>>()
      .mockResolvedValueOnce(early)
      .mockResolvedValueOnce(Response.json({ username: 'ana' }));
    const answer = readRetryingUnavailable(read);
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(2);
    expect((await answer).status).toBe(200);
  });

  it('waits only the rest of the second after a 503 that took part of it', async () => {
    const read = vi
      .fn<() => Promise<Response>>()
      .mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        return unavailable();
      })
      .mockResolvedValueOnce(Response.json({ signedIn: true }));
    const answer = readRetryingUnavailable(read);
    await vi.advanceTimersByTimeAsync(999);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(2);
    expect((await answer).status).toBe(200);
  });

  it('pauses no longer than a second when the clock is set back during a read', async () => {
    const read = vi
      .fn<() => Promise<Response>>()
      .mockImplementationOnce(async () => {
        vi.setSystemTime(Date.now() - 60_000);
        return unavailable();
      })
      .mockResolvedValueOnce(Response.json({ signedIn: true }));
    const answer = readRetryingUnavailable(read);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(read).toHaveBeenCalledTimes(2);
    expect((await answer).status).toBe(200);
  });

  it('gives the database eight seconds to start', async () => {
    const read = vi.fn(unavailableAfterServerWait);
    const answer = readRetryingUnavailable(read);
    await vi.advanceTimersByTimeAsync(4 * SERVER_WAIT_FOR_DATABASE_MS);
    expect((await answer).status).toBe(503);
    expect(read).toHaveBeenCalledTimes(4);
  });

  it('repeats an immediate 503 a second later and returns the first other answer', async () => {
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

  it('returns the fourth 503 after three retries', async () => {
    const read = vi.fn(async () => unavailable());
    const answer = readRetryingUnavailable(read);
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await answer).status).toBe(503);
    expect(read).toHaveBeenCalledTimes(4);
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
