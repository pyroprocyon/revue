package com.revue.funnel.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.revue.funnel.application.FunnelCounter;
import com.revue.funnel.application.FunnelTotals;
import com.revue.funnel.domain.CountedStep;
import com.revue.identity.EmailTestConfiguration.AdjustableClock;
import com.zaxxer.hikari.HikariDataSource;
import com.zaxxer.hikari.HikariPoolMXBean;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.dao.QueryTimeoutException;

/** The hosted database's awake hours are limited, so these tests count every save. */
@ExtendWith(OutputCaptureExtension.class)
class FunnelTotalsSaverTests {
    private static final Duration LOOK = Duration.ofSeconds(15);
    private static final Duration LONGEST_WAIT = Duration.ofHours(6);

    private final AdjustableClock clock = new AdjustableClock();
    private final PausingDatabase database = new PausingDatabase();
    private final FunnelCounter counter = new FunnelCounter(clock);
    private FunnelTotalsSaver saver;

    @BeforeEach
    void setUp() throws Exception {
        var dataSource = mock(HikariDataSource.class);
        var pool = mock(HikariPoolMXBean.class);
        when(dataSource.unwrap(any())).thenReturn(dataSource);
        when(dataSource.getHikariPoolMXBean()).thenReturn(pool);
        when(pool.getTotalConnections()).thenAnswer(_ -> database.holdsConnection() ? 1 : 0);
        saver = new FunnelTotalsSaver(counter, database, dataSource, clock, LOOK, LONGEST_WAIT);
    }

    @Test
    void savesSoonAfterSomethingElseWakesTheDatabase() {
        visitorsOpenLinksFor(Duration.ofHours(1));
        assertThat(database.tries).isZero();

        database.use();
        visitorsOpenLinksFor(LOOK);

        assertThat(database.savedSteps).isEqualTo(241);
    }

    @Test
    void steadyVisitorsNeverKeepTheDatabaseAwake() {
        database.use();
        visitorsOpenLinksFor(Duration.ofHours(24));

        assertThat(database.tries).isEqualTo(3);
        assertThat(counter.hasWaiting()).isTrue();
    }

    @Test
    void savesEveryHourWhileLearnersKeepTheDatabaseAwake() {
        database.use();
        Instant end = clock.instant().plus(Duration.ofHours(12));
        while (clock.instant().isBefore(end)) {
            database.use();
            visitorsOpenLinksFor(LOOK);
        }

        assertThat(database.tries).isEqualTo(11);
    }

    @Test
    void savesNewSignupAtTheNextLook() {
        visitorsOpenLinksFor(LOOK);
        counter.countSignup("human-body", "fb-bio");
        saver.saveWhenDue();

        assertThat(database.savedSteps).isEqualTo(2);
    }

    @Test
    void savesNothingWithoutVisitors() {
        database.use();
        lookFor(Duration.ofHours(12));

        assertThat(database.tries).isZero();
    }

    @Test
    void triesAgainWhileTheDatabaseIsStillWaking(CapturedOutput output) {
        database.failures = 2;
        counter.countSignup("human-body", null);
        lookFor(LOOK.multipliedBy(3));

        assertThat(database.tries).isEqualTo(3);
        assertThat(database.savedSteps).isOne();
        assertThat(output.getOut().lines().filter(line -> line.contains("funnel.totals_save_failed"))).hasSize(2);
        assertThat(output.getOut().lines().filter(line -> line.contains("funnel.totals_saved"))).hasSize(1);
        assertThat(output.getOut()).doesNotContain("human-body", "secret detail");
    }

    @Test
    void outageGetsThreeTriesThenWaitsForAnotherReason() {
        database.failures = Integer.MAX_VALUE;
        counter.countSignup("human-body", null);
        lookFor(Duration.ofHours(5));
        assertThat(database.tries).isEqualTo(3);

        database.failures = 0;
        database.use();
        lookFor(LOOK);

        assertThat(database.savedSteps).isOne();
    }

    @Test
    void saveThatAlwaysFailsNeverKeepsTheDatabaseAwake() {
        database.failures = Integer.MAX_VALUE;
        database.failuresUseTheConnection = true;
        counter.countReported("open", "human-body", null);
        lookFor(Duration.ofHours(13));

        assertThat(database.tries).isEqualTo(6);
    }

    @Test
    void savesBeforeTheAppStopsEvenWhenTheFirstTriesFail() throws Exception {
        saver.startLooking();
        counter.countReported("open", "human-body", null);
        database.failures = 2;

        saver.saveBeforeStop();

        assertThat(database.savedSteps).isOne();
        assertThat(counter.hasWaiting()).isFalse();
    }

    private void visitorsOpenLinksFor(Duration time) {
        Instant end = clock.instant().plus(time);
        while (clock.instant().isBefore(end)) {
            counter.countReported("open", "human-body", null);
            lookFor(LOOK);
        }
    }

    private void lookFor(Duration time) {
        Instant end = clock.instant().plus(time);
        while (clock.instant().isBefore(end)) {
            clock.advance(LOOK);
            saver.saveWhenDue();
        }
    }

    /** Holds its connection for four idle minutes, as the app's pool does. */
    private final class PausingDatabase implements FunnelTotals {
        private static final Duration IDLE_CONNECTION = Duration.ofMinutes(4);
        private Instant lastUsed = Instant.MIN;
        private int failures;
        private boolean failuresUseTheConnection;
        private int tries;
        private long savedSteps;

        boolean holdsConnection() {
            return clock.instant().isBefore(lastUsed.plus(IDLE_CONNECTION));
        }

        void use() {
            lastUsed = clock.instant();
        }

        @Override
        public void add(Map<CountedStep, Long> newTotals) {
            tries++;
            if (failures > 0) {
                failures--;
                if (failuresUseTheConnection) {
                    use();
                }
                throw new QueryTimeoutException("secret detail");
            }
            use();
            savedSteps += newTotals.values().stream().mapToLong(Long::longValue).sum();
        }
    }
}
