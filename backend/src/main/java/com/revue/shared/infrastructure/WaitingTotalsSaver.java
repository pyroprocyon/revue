package com.revue.shared.infrastructure;

import jakarta.annotation.PreDestroy;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;

/**
 * Saves totals that wait in memory when something else has already woken the database, when one of them should be saved
 * soon, once they have waited too long, and before the app stops.
 *
 * <p>The hosted database's awake hours are the tightest limit. A save leaves its own connection open for four minutes,
 * so an open connection counts as someone else's only after the pool was seen empty since the last try. Otherwise each
 * save would lead to the next one and the database would never pause.
 *
 * <p>The looks run on their own thread, because a stalled save on the shared scheduler would hold up the account purge.
 *
 * @param <T> what one total counts
 */
public abstract class WaitingTotalsSaver<T> {
    static final int MOST_TRIES = 3;
    private static final Duration LONGEST_WAIT_WHILE_AWAKE = Duration.ofHours(1);
    private static final Duration RUNNING_SAVE_AT_STOP = Duration.ofSeconds(5);
    private static final Logger LOG = LoggerFactory.getLogger(WaitingTotalsSaver.class);

    private final String name;
    private final DataSource dataSource;
    private final Clock clock;
    private final Duration lookEvery;
    private final Duration longestWait;
    private final ScheduledExecutorService looks;

    private boolean databaseSleptSinceLastTry;
    private int failedTries;
    private @Nullable Instant waitingSince;

    /** The name starts the log events, such as {@code funnel.totals_saved}. */
    protected WaitingTotalsSaver(
        String name,
        DataSource dataSource,
        Clock clock,
        Duration lookEvery,
        Duration longestWait) {
        this.name = name;
        this.dataSource = dataSource;
        this.clock = clock;
        this.lookEvery = lookEvery;
        this.longestWait = longestWait;
        looks = Executors
            .newSingleThreadScheduledExecutor(Thread.ofPlatform().daemon().name(name + "-totals").factory());
    }

    protected abstract boolean hasWaiting();

    /** Whether a waiting total is worth waking the database for at the next look. */
    protected boolean shouldSaveSoon() {
        return false;
    }

    protected abstract Map<T, Long> takeWaiting();

    protected abstract void putBack(Map<T, Long> unsaved);

    /** Adds to the stored totals, all of them or none. */
    protected abstract void store(Map<T, Long> newTotals);

    @EventListener(ApplicationReadyEvent.class)
    public void startLooking() {
        looks.scheduleWithFixedDelay(
            this::saveWhenDue,
            lookEvery.toMillis(),
            lookEvery.toMillis(),
            TimeUnit.MILLISECONDS);
    }

    /** Looks once whether a reason to save has come up. */
    public void saveWhenDue() {
        boolean databaseAwake = DatabaseConnections.anyOpen(dataSource);
        if (!databaseAwake) {
            databaseSleptSinceLastTry = true;
        }
        if (!hasWaiting()) {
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
        if (wokenBySomethingElse || shouldSaveSoon() || waitedTooLong || retrying) {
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
    public void saveBeforeStop() throws InterruptedException {
        looks.shutdown();
        looks.awaitTermination(RUNNING_SAVE_AT_STOP.toMillis(), TimeUnit.MILLISECONDS);
        for (int tries = 0; tries < MOST_TRIES && hasWaiting(); tries++) {
            trySave();
        }
    }

    /**
     * Keeps the totals after a failure. When the database saved them but its answer was lost, the next try adds them
     * again.
     */
    private boolean trySave() {
        var taken = takeWaiting();
        String operationId = UUID.randomUUID().toString();
        try {
            store(taken);
        } catch (RuntimeException failure) {
            putBack(taken);
            LOG.atWarn()
                .addKeyValue("operation.id", operationId)
                .addKeyValue("event.name", name + ".totals_save_failed")
                .addKeyValue("event.outcome", "failure")
                .addKeyValue("event.reason", failure.getClass().getSimpleName())
                .addKeyValue(name + ".totals", taken.size())
                .log("Totals weren't saved and are kept for the next try");
            return false;
        }
        LOG.atInfo()
            .addKeyValue("operation.id", operationId)
            .addKeyValue("event.name", name + ".totals_saved")
            .addKeyValue("event.outcome", "success")
            .addKeyValue(name + ".totals", taken.size())
            .log("Totals saved");
        return true;
    }
}
