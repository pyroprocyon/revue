package com.revue.identity.infrastructure;

import java.time.Duration;
import java.time.Instant;

final class LogPause {
    private final Duration length;
    private Instant end = Instant.MIN;

    LogPause(Duration length) {
        this.length = length;
    }

    synchronized boolean allows(Instant now) {
        if (now.isBefore(end)) {
            return false;
        }
        end = now.plus(length);
        return true;
    }
}
