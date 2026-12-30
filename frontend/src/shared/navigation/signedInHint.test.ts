import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LAST_LEARNER_KEY,
  LAST_TODAY_KEY,
  SIGN_IN_LASTS_MS,
  SIGNED_IN_AT_KEY,
  SIGNED_IN_HINT_KEY,
  forgetEndedSignIn,
  lastLearner,
  noteSignIn,
  rememberLastLearner,
  saveSignedInHint,
  shouldWaitForSession,
} from './signedInHint';

afterEach(() => vi.restoreAllMocks());

function openLater(milliseconds: number) {
  const now = Date.now();
  vi.spyOn(Date, 'now').mockReturnValue(now + milliseconds);
  forgetEndedSignIn();
}

describe('signed-in hint', () => {
  it('forgets the last learner when a signed-out session is confirmed', () => {
    saveSignedInHint(true);
    rememberLastLearner('ana');

    saveSignedInHint(false);

    expect(localStorage.getItem(SIGNED_IN_HINT_KEY)).toBeNull();
    expect(localStorage.getItem(LAST_LEARNER_KEY)).toBeNull();
  });

  it('forgets the learner and their last Today once the sign-in cookie has ended', () => {
    noteSignIn('ana');
    localStorage.setItem(LAST_TODAY_KEY, '{}');

    openLater(SIGN_IN_LASTS_MS);

    expect(shouldWaitForSession()).toBe(false);
    expect(lastLearner()).toBeNull();
    expect(localStorage.getItem(LAST_TODAY_KEY)).toBeNull();
    expect(localStorage.getItem(SIGNED_IN_AT_KEY)).toBeNull();
  });

  it('keeps the learner until the cookie ends, however often the server confirms them', () => {
    noteSignIn('ana');
    saveSignedInHint(true);

    openLater(SIGN_IN_LASTS_MS - 60_000);

    expect(lastLearner()).toBe('ana');
  });

  it('keeps a sign-in whose start was never saved', () => {
    saveSignedInHint(true);

    openLater(SIGN_IN_LASTS_MS * 2);

    expect(shouldWaitForSession()).toBe(true);
  });
});
