package com.revue.reviews.application;

import org.jspecify.annotations.Nullable;

/**
 * How long a learner took to reveal a card and then to rate it, in milliseconds, and whether they typed an answer. Null
 * means unknown, such as when they left the page.
 */
public record AnswerTimes(@Nullable Integer revealMs, @Nullable Integer ratingMs, @Nullable Boolean answerTyped) {
    private static final int MAX_MS = 300_000;

    /** Accepts any reported time, because a wrong time must never cost the learner a rating. */
    public static AnswerTimes reported(
        @Nullable Long revealMs,
        @Nullable Long ratingMs,
        @Nullable Boolean answerTyped) {
        return new AnswerTimes(storedMs(revealMs), storedMs(ratingMs), answerTyped);
    }

    static @Nullable Integer storedMs(@Nullable Long reported) {
        return reported == null || reported < 0 ? null : (int) Math.min(reported, MAX_MS);
    }
}
