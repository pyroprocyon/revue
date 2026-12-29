package com.revue.shared.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.revue.identity.EmailTestConfiguration.AdjustableClock;
import com.zaxxer.hikari.HikariDataSource;
import com.zaxxer.hikari.HikariPoolMXBean;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

class WaitingTotalsSaverTests {
    private static final Duration LOOK = Duration.ofSeconds(15);
    private static final Duration LONGEST_WAIT = Duration.ofHours(6);
    private static final Duration IDLE_CONNECTION = Duration.ofMinutes(4);

    private final AdjustableClock clock = new AdjustableClock();
    private Instant databaseLastUsed = Instant.MIN;
    private int wakes;

    @Test
    void severalSaversShareEachWakeOfTheDatabase() throws Exception {
        var pool = mock(HikariPoolMXBean.class);
        var dataSource = mock(HikariDataSource.class);
        when(dataSource.unwrap(any())).thenReturn(dataSource);
        when(dataSource.getHikariPoolMXBean()).thenReturn(pool);
        when(pool.getTotalConnections()).thenAnswer(_ -> databaseHoldsConnection() ? 1 : 0);
        var visits = new SteadyTotals("visits", dataSource);
        var crashes = new SteadyTotals("crashes", dataSource);

        Instant firstCrash = clock.instant().plus(Duration.ofMinutes(330));
        Instant nextDay = clock.instant().plus(Duration.ofHours(24));
        while (clock.instant().isBefore(nextDay)) {
            clock.advance(LOOK);
            visits.countAndLook();
            if (clock.instant().isAfter(firstCrash)) {
                crashes.countAndLook();
            }
        }

        assertThat(wakes).isEqualTo(3);
        assertThat(visits.saves).isEqualTo(3);
        assertThat(crashes.saves).isEqualTo(3);
    }

    private boolean databaseHoldsConnection() {
        return clock.instant().isBefore(databaseLastUsed.plus(IDLE_CONNECTION));
    }

    private final class SteadyTotals extends WaitingTotalsSaver<String> {
        private Map<String, Long> waiting = new HashMap<>();
        private int saves;

        SteadyTotals(String name, HikariDataSource dataSource) {
            super(name, dataSource, clock, LOOK, LONGEST_WAIT);
        }

        void countAndLook() {
            waiting.merge("counted", 1L, Long::sum);
            saveWhenDue();
        }

        @Override
        protected boolean hasWaiting() {
            return !waiting.isEmpty();
        }

        @Override
        protected Map<String, Long> takeWaiting() {
            var taken = waiting;
            waiting = new HashMap<>();
            return taken;
        }

        @Override
        protected void putBack(Map<String, Long> unsaved) {
            unsaved.forEach((counted, times) -> waiting.merge(counted, times, Long::sum));
        }

        @Override
        protected void store(Map<String, Long> newTotals) {
            if (!databaseHoldsConnection()) {
                wakes++;
            }
            databaseLastUsed = clock.instant();
            saves++;
        }
    }
}
