package com.revue.identity.domain;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Optional;
import org.jspecify.annotations.Nullable;

/**
 * The codes already made today, which limit the next one. Resend's free plan sends 100 emails a day, and these limits
 * leave the rest for notices. They are also part of what makes an eight-digit code safe.
 */
public record CodeUsage(
    int all,
    int verification,
    int verificationForAccount,
    int verificationToAddress,
    @Nullable Instant newestToAddress) {
    static final int ALL_CODES_A_DAY = 80;
    private static final int VERIFICATION_CODES_A_DAY = 60;
    private static final int VERIFICATION_CODES_A_DAY_EACH = 5;
    private static final Duration PAUSE_BETWEEN_CODES = Duration.ofSeconds(60);

    /** The start of the UTC day, as Resend counts it. */
    public static Instant startOfDay(Instant now) {
        return now.truncatedTo(ChronoUnit.DAYS);
    }

    /** The limit that stops another verification code, or nothing when one may be made. */
    public Optional<Refusal> verificationRefusalAt(Instant now) {
        if (all >= ALL_CODES_A_DAY || verification >= VERIFICATION_CODES_A_DAY) {
            return Optional.of(new Refusal(Limit.WHOLE_APP, untilTomorrow(now)));
        }
        if (verificationForAccount >= VERIFICATION_CODES_A_DAY_EACH
            || verificationToAddress >= VERIFICATION_CODES_A_DAY_EACH) {
            return Optional.of(new Refusal(Limit.LEARNER, untilTomorrow(now)));
        }
        return pauseAfter(newestToAddress, now);
    }

    static Duration untilTomorrow(Instant now) {
        return Duration.between(now, startOfDay(now).plus(1, ChronoUnit.DAYS));
    }

    static Optional<Refusal> pauseAfter(@Nullable Instant newestCode, Instant now) {
        return Optional.ofNullable(newestCode)
            .map(newest -> Duration.between(now, newest.plus(PAUSE_BETWEEN_CODES)))
            .filter(Duration::isPositive)
            .map(pause -> new Refusal(Limit.LEARNER, pause));
    }

    /** Whose limit was reached, and how long until it allows another code. */
    public record Refusal(Limit limit, Duration retryAfter) {
    }

    /** The learner's own limit, or the one all learners share. */
    public enum Limit {
        LEARNER,
        WHOLE_APP
    }
}
