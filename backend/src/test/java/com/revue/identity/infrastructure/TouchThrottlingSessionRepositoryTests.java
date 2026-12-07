package com.revue.identity.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.Test;
import org.springframework.session.MapSession;
import org.springframework.session.MapSessionRepository;

class TouchThrottlingSessionRepositoryTests {
    private static final Duration TOUCH_INTERVAL = Duration.ofMinutes(5);

    private final MapSessionRepository store = new MapSessionRepository(new ConcurrentHashMap<>());
    private final Instant stored = Instant.now().truncatedTo(ChronoUnit.MILLIS);

    @Test
    void everyInstanceSkipsTouchesWithinFiveMinutesOfTheStoredAccess() {
        String id = storedSession(Duration.ofDays(7));
        var first = new TouchThrottlingSessionRepository(store, TOUCH_INTERVAL);
        var second = new TouchThrottlingSessionRepository(store, TOUCH_INTERVAL);

        touch(first, id, stored.plus(Duration.ofMinutes(4)));
        touch(second, id, stored.plus(TOUCH_INTERVAL).minusMillis(1));
        assertThat(store.findById(id).getLastAccessedTime()).isEqualTo(stored);

        touch(second, id, stored.plus(TOUCH_INTERVAL));
        assertThat(store.findById(id).getLastAccessedTime()).isEqualTo(stored.plus(TOUCH_INTERVAL));
    }

    @Test
    void instancesWithSlowerClocksKeepTheStoredAccess() {
        String id = storedSession(Duration.ofDays(7));
        var sessions = new TouchThrottlingSessionRepository(store, TOUCH_INTERVAL);

        touch(sessions, id, stored.minus(Duration.ofMinutes(10)));
        assertThat(store.findById(id).getLastAccessedTime()).isEqualTo(stored);
    }

    @Test
    void shortIdleTimeoutsLimitTheSkipToHalfOfThem() {
        String id = storedSession(Duration.ofMinutes(4));
        var sessions = new TouchThrottlingSessionRepository(store, TOUCH_INTERVAL);

        touch(sessions, id, stored.plus(Duration.ofMinutes(2)).minusMillis(1));
        assertThat(store.findById(id).getLastAccessedTime()).isEqualTo(stored);

        touch(sessions, id, stored.plus(Duration.ofMinutes(2)));
        assertThat(store.findById(id).getLastAccessedTime()).isEqualTo(stored.plus(Duration.ofMinutes(2)));
    }

    private String storedSession(Duration idleTimeout) {
        var session = new MapSession();
        session.setLastAccessedTime(stored);
        session.setMaxInactiveInterval(idleTimeout);
        store.save(session);
        return session.getId();
    }

    private static void touch(TouchThrottlingSessionRepository sessions, String id, Instant at) {
        var session = sessions.findById(id);
        assertThat(session).isNotNull();
        session.setLastAccessedTime(at);
        sessions.save(session);
    }
}
