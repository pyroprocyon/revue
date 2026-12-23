package com.revue.identity.application;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;

/** Limits how often the whole app answers one public request. Every restart starts the count again. */
final class MinuteAllowance {
    private final int requestsAminute;
    private Instant minute = Instant.MIN;
    private int taken;

    MinuteAllowance(int requestsAminute) {
        this.requestsAminute = requestsAminute;
    }

    synchronized void take(Instant now) {
        Instant currentMinute = now.truncatedTo(ChronoUnit.MINUTES);
        if (!currentMinute.equals(minute)) {
            minute = currentMinute;
            taken = 0;
        }
        if (taken >= requestsAminute) {
            throw new AccountProblem(
                AccountProblem.Kind.OVERLOADED,
                "Revue is busy. Try again in a minute.",
                Duration.between(now, minute.plus(1, ChronoUnit.MINUTES)));
        }
        taken++;
    }
}
