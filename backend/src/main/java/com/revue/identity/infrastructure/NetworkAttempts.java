package com.revue.identity.infrastructure;

import com.revue.identity.infrastructure.ClientNetwork.Network;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
class NetworkAttempts {
    static final int MOST_WINDOWS = 10_000;

    private static final Logger LOG = LoggerFactory.getLogger(NetworkAttempts.class);

    private final Map<Window, Integer> counts = new HashMap<>();
    private final LogPause fullWarnings = new LogPause(Duration.ofMinutes(10));
    private final Clock clock;

    NetworkAttempts(Clock clock) {
        this.clock = clock;
    }

    record Window(Network network, NetworkLimit limit, Instant end) {
    }

    Window currentWindow(Network network, NetworkLimit limit) {
        return new Window(network, limit, limit.windowEnd(clock.instant()));
    }

    synchronized int counted(Window window) {
        return counts.getOrDefault(window, 0);
    }

    /**
     * Returns the new count, or 0 when there is no room for another window. Someone with that many addresses already
     * gets around these limits, and refusing every new network would lock everyone else out for them.
     */
    synchronized int count(Window window) {
        removeEnded();
        if (!counts.containsKey(window) && counts.size() >= MOST_WINDOWS) {
            warnThatCountsAreFull();
            return 0;
        }
        return counts.merge(window, 1, Integer::sum);
    }

    @Scheduled(initialDelay = 1, fixedRate = 1, timeUnit = TimeUnit.HOURS)
    synchronized void removeEnded() {
        Instant now = clock.instant();
        counts.keySet().removeIf(window -> !window.end().isAfter(now));
    }

    private void warnThatCountsAreFull() {
        if (fullWarnings.allows(clock.instant())) {
            LOG.atWarn()
                .addKeyValue("event.name", "auth.network_counts_full")
                .addKeyValue("event.outcome", "failure")
                .addKeyValue("network_counts.most", MOST_WINDOWS)
                .log("New networks are not counted until earlier windows end");
        }
    }
}
