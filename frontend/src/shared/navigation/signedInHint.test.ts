import { describe, expect, it } from 'vitest';
import { LAST_LEARNER_KEY, SIGNED_IN_HINT_KEY, rememberLastLearner, saveSignedInHint } from './signedInHint';

describe('signed-in hint', () => {
  it('forgets the last learner when a signed-out session is confirmed', () => {
    saveSignedInHint(true);
    rememberLastLearner('ana');

    saveSignedInHint(false);

    expect(localStorage.getItem(SIGNED_IN_HINT_KEY)).toBeNull();
    expect(localStorage.getItem(LAST_LEARNER_KEY)).toBeNull();
  });
});
