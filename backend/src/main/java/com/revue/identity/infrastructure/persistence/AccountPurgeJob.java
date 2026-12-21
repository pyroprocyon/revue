package com.revue.identity.infrastructure.persistence;

import com.revue.identity.infrastructure.persistence.JdbcAccountPurgeStore.OverdueDeletion;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.slf4j.event.Level;
import org.slf4j.spi.LoggingEventBuilder;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.NestedExceptionUtils;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Erases accounts whose deletion deadline has passed, at startup and daily. The one-off operator commands start the
 * whole application on another machine, whose clock must not decide who is overdue, so they run without this job.
 */
@Component
@ConditionalOnBooleanProperty(name = {"revue.account.reset-password",
    "revue.content.publish"}, havingValue = false, matchIfMissing = true)
class AccountPurgeJob {
    static final Duration JOURNAL_RETENTION = Duration.ofDays(30);

    private static final Logger LOG = LoggerFactory.getLogger(AccountPurgeJob.class);
    private static final int BATCH_SIZE = 100;
    private static final String EVENT_NAME = "event.name";
    private static final String EVENT_OUTCOME = "event.outcome";
    private static final String EVENT_REASON = "event.reason";
    private static final String FAILURE = "failure";
    private static final String RUN_EVENT = "account.purge_run";

    private final JdbcAccountPurgeStore accounts;
    private final Clock clock;

    AccountPurgeJob(JdbcAccountPurgeStore accounts, Clock clock) {
        this.accounts = accounts;
        this.clock = clock;
    }

    @EventListener(ApplicationReadyEvent.class)
    void purgeAtStartup() {
        run("startup");
    }

    // Neon pauses after five idle minutes, so running a minute after the deck cleanup shares its wake-up.
    @Scheduled(cron = "0 2 12 * * *", zone = "Asia/Manila")
    void purgeDaily() {
        run("scheduled");
    }

    // Spring Boot stops the application when a startup listener throws, so no failure here may escape.
    private void run(String trigger) {
        try (var _ = MDC.putCloseable("operation.id", UUID.randomUUID().toString())) {
            try {
                Instant started = clock.instant();
                Map<Outcome, Integer> outcomes = purgeOverdueAccounts(started);
                accounts.forgetDeletionsFinishedBefore(started.minus(JOURNAL_RETENTION));
                logRun(trigger, outcomes, accounts.oldestOverdueDeadline(started).orElse(null));
            } catch (RuntimeException failure) {
                failureEvent(Level.ERROR, RUN_EVENT, failure).addKeyValue("job.trigger", trigger)
                    .log("Account purge stopped early; the next run will retry");
            }
        }
    }

    private Map<Outcome, Integer> purgeOverdueAccounts(Instant started) {
        var outcomes = new EnumMap<Outcome, Integer>(Outcome.class);
        @Nullable
        OverdueDeletion last = null;
        List<OverdueDeletion> batch;
        do {
            batch = accounts.overdue(started, last, BATCH_SIZE);
            for (var deletion : batch) {
                outcomes.merge(purge(deletion, started), 1, Integer::sum);
                last = deletion;
            }
        } while (batch.size() == BATCH_SIZE);
        return outcomes;
    }

    private Outcome purge(OverdueDeletion deletion, Instant started) {
        try {
            if (accounts.purge(deletion, started)) {
                return Outcome.PURGED;
            }
            LOG.atInfo()
                .addKeyValue(EVENT_NAME, "account.purge_skipped")
                .addKeyValue(EVENT_OUTCOME, "skipped")
                .addKeyValue(EVENT_REASON, "locked_or_no_longer_due")
                .addKeyValue("entity.id", deletion.accountId().toString())
                .log("Account purge skipped; the next run will check it again");
            return Outcome.SKIPPED;
        } catch (RuntimeException failure) {
            failureEvent(Level.WARN, "account.purge_failed", failure)
                .addKeyValue("entity.id", deletion.accountId().toString())
                .log("Account purge failed; the next run will retry");
            return Outcome.FAILED;
        }
    }

    private static LoggingEventBuilder failureEvent(Level level, String name, RuntimeException failure) {
        Throwable cause = NestedExceptionUtils.getMostSpecificCause(failure);
        var event = LOG.atLevel(level)
            .addKeyValue(EVENT_NAME, name)
            .addKeyValue(EVENT_OUTCOME, FAILURE)
            .addKeyValue(EVENT_REASON, failure.getClass().getSimpleName())
            .addKeyValue("error.cause_type", cause.getClass().getSimpleName());
        return cause instanceof SQLException database ? event.addKeyValue("error.code", database.getSQLState()) : event;
    }

    private static void logRun(String trigger, Map<Outcome, Integer> outcomes, @Nullable Instant oldestOverdue) {
        boolean failed = outcomes.containsKey(Outcome.FAILED);
        var event = (failed ? LOG.atWarn() : LOG.atInfo()).addKeyValue(EVENT_NAME, RUN_EVENT)
            .addKeyValue(EVENT_OUTCOME, failed ? FAILURE : "success")
            .addKeyValue("job.trigger", trigger)
            .addKeyValue("purge.purged", outcomes.getOrDefault(Outcome.PURGED, 0))
            .addKeyValue("purge.skipped", outcomes.getOrDefault(Outcome.SKIPPED, 0))
            .addKeyValue("purge.failed", outcomes.getOrDefault(Outcome.FAILED, 0));
        if (oldestOverdue != null) {
            event = event.addKeyValue("purge.oldest_overdue", oldestOverdue.toString());
        }
        event.log("Account purge finished");
    }

    private enum Outcome {
        PURGED,
        SKIPPED,
        FAILED
    }
}
