package com.revue.identity.infrastructure;

import com.revue.identity.infrastructure.ClientNetwork.Network;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
class NetworkAttempts {
    static final int MOST_WINDOWS_IN_A_ROOM = 10_000;

    private static final Logger LOG = LoggerFactory.getLogger(NetworkAttempts.class);

    private final Room networks = new Room("networks");
    /** Apart from the networks, because one network can try 120 names in a window and so take up their room. */
    private final Room names = new Room("names");
    private final Clock clock;

    NetworkAttempts(Clock clock) {
        this.clock = clock;
    }

    record CountedTries(Network network, NetworkLimit limit, @Nullable String nameHash) {
    }

    record Window(CountedTries tries, Instant end) {
        NetworkLimit limit() {
            return tries.limit();
        }
    }

    private record Room(String name, Map<Window, Integer> counts, LogPause fullWarnings) {
        Room(String name) {
            this(name, new HashMap<>(), new LogPause(Duration.ofMinutes(10)));
        }
    }

    Window currentWindow(CountedTries tries) {
        return new Window(tries, tries.limit().windowEnd(clock.instant()));
    }

    synchronized int counted(Window window) {
        return roomOf(window).counts().getOrDefault(window, 0);
    }

    /**
     * Returns the new count, or 0 when there is no room for another window. Someone with that many addresses already
     * gets around these limits, and refusing everything new would lock everyone else out for them.
     */
    synchronized int count(Window window) {
        removeEnded();
        Room room = roomOf(window);
        if (!room.counts().containsKey(window) && room.counts().size() >= MOST_WINDOWS_IN_A_ROOM) {
            warnThatItIsFull(room);
            return 0;
        }
        return room.counts().merge(window, 1, Integer::sum);
    }

    synchronized void forget(Window window) {
        roomOf(window).counts().remove(window);
    }

    @Scheduled(initialDelay = 1, fixedRate = 1, timeUnit = TimeUnit.HOURS)
    synchronized void removeEnded() {
        Instant now = clock.instant();
        for (Room room : List.of(networks, names)) {
            room.counts().keySet().removeIf(window -> !window.end().isAfter(now));
        }
    }

    private Room roomOf(Window window) {
        return window.tries().nameHash() == null ? networks : names;
    }

    private void warnThatItIsFull(Room room) {
        if (room.fullWarnings().allows(clock.instant())) {
            LOG.atWarn()
                .addKeyValue("event.name", "auth.network_counts_full")
                .addKeyValue("event.outcome", "failure")
                .addKeyValue("network_counts.room", room.name())
                .addKeyValue("network_counts.most", MOST_WINDOWS_IN_A_ROOM)
                .log("New {} are not counted until earlier windows end", room.name());
        }
    }
}
