package com.revue.funnel.infrastructure;

import com.revue.funnel.application.FunnelCounter;
import com.revue.funnel.application.FunnelTotals;
import com.revue.shared.infrastructure.DatabaseConnections;
import jakarta.annotation.PreDestroy;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * Saves the waiting totals when something else has already woken the database, soon after a signup, once they have
 * waited too long, and before the app stops.
 *
 * <p>The hosted database's awake hours are the tightest limit. A save leaves its own connection open for four minutes,
 * so an open connection counts as someone else's only after the pool was seen empty since the last try. Otherwise each
 * save would lead to the next one and the database would never pause.
 *
 * <p>The looks run on their own thread, because a stalled save on the shared scheduler would hold up the account purge.
 */
@Component
class FunnelTotalsSaver {
    static final int MOST_TRIES = 3;
    private static final Duration LONGEST_WAIT_WHILE_AWAKE = Duration.ofHours(1);
    private static final Duration RUNNING_SAVE_AT_STOP = Duration.ofSeconds(5);
    private static final Logger LOG = LoggerFactory.getLogger(FunnelTotalsSaver.class);

    private final FunnelCounter counter;
    private final FunnelTotals totals;
    private final DataSource dataSource;
    private final Clock clock;
    private final Duration lookEvery;
    private final Duration longestWait;
    private final ScheduledExecutorService looks = Executors
        .newSingleThreadScheduledExecutor(Thread.ofPlatform().daemon().name("funnel-totals").factory());

    private boolean databaseSleptSinceLastTry;
    private int failedTries;
    private @Nullable Instant waitingSince;

    FunnelTotalsSaver(
        FunnelCounter counter,
        FunnelTotals totals,
        DataSource dataSource,
        Clock clock,
        @Value("${revue.funnel.look-every}") Duration lookEvery,
        @Value("${revue.funnel.longest-wait}") Duration longestWait) {
        this.counter = counter;
        this.totals = totals;
        this.dataSource = dataSource;
        this.clock = clock;
        this.lookEvery = lookEvery;
        this.longestWait = longestWait;
    }

    @EventListener(ApplicationReadyEvent.class)
    void startLooking() {
        looks.scheduleWithFixedDelay(
            this::saveWhenDue,
            lookEvery.toMillis(),
            lookEvery.toMillis(),
            TimeUnit.MILLISECONDS);
    }

    void saveWhenDue() {
        boolean databaseAwake = DatabaseConnections.anyOpen(dataSource);
        if (!databaseAwake) {
            databaseSleptSinceLastTry = true;
        }
        if (!counter.hasWaiting()) {
            return;
        }
        Instant now = clock.instant();
        if (waitingSince == null) {
            waitingSince = now;
        }
        boolean wokenBySomethingElse = databaseAwake && databaseSleptSinceLastTry;
        Duration waited = Duration.between(waitingSince, now);
        boolean waitedTooLong = waited.compareTo(longestWait) >= 0
            || databaseAwake && waited.compareTo(LONGEST_WAIT_WHILE_AWAKE) >= 0;
        boolean retrying = failedTries > 0;
        if (wokenBySomethingElse || counter.hasNewSignup() || waitedTooLong || retrying) {
            save(now);
        }
    }

    private void save(Instant now) {
        databaseSleptSinceLastTry = false;
        if (trySave()) {
            failedTries = 0;
            waitingSince = null;
            return;
        }
        failedTries++;
        if (failedTries == MOST_TRIES) {
            failedTries = 0;
            waitingSince = now;
        }
    }

    @PreDestroy
    void saveBeforeStop() throws InterruptedException {
        looks.shutdown();
        looks.awaitTermination(RUNNING_SAVE_AT_STOP.toMillis(), TimeUnit.MILLISECONDS);
        for (int tries = 0; tries < MOST_TRIES && counter.hasWaiting(); tries++) {
            trySave();
        }
    }

    /**
     * Keeps the totals after a failure. When the database saved them but its answer was lost, the next try adds them
     * again.
     */
    private boolean trySave() {
        var taken = counter.takeWaiting();
        String operationId = UUID.randomUUID().toString();
        try {
            totals.add(taken);
        } catch (RuntimeException failure) {
            counter.putBack(taken);
            LOG.atWarn()
                .addKeyValue("operation.id", operationId)
                .addKeyValue("event.name", "funnel.totals_save_failed")
                .addKeyValue("event.outcome", "failure")
                .addKeyValue("event.reason", failure.getClass().getSimpleName())
                .addKeyValue("funnel.totals", taken.size())
                .log("Funnel totals weren't saved and are kept for the next try");
            return false;
        }
        LOG.atInfo()
            .addKeyValue("operation.id", operationId)
            .addKeyValue("event.name", "funnel.totals_saved")
            .addKeyValue("event.outcome", "success")
            .addKeyValue("funnel.totals", taken.size())
            .log("Funnel totals saved");
        return true;
    }
}
