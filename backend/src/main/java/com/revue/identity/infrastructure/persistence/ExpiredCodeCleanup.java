package com.revue.identity.infrastructure.persistence;

import java.time.Clock;
import java.time.Duration;
import java.time.ZoneOffset;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.NestedExceptionUtils;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Deletes emailed codes after two days, used or not, at startup and daily. The daily limits count the newer ones, so
 * nothing else may delete them. The one-off operator commands run on another machine, whose clock must not decide this.
 */
@Component
@ConditionalOnBooleanProperty(name = {"revue.account.reset-password",
    "revue.content.publish"}, havingValue = false, matchIfMissing = true)
class ExpiredCodeCleanup {
    private static final Duration KEPT_FOR = Duration.ofDays(2);
    private static final Logger LOG = LoggerFactory.getLogger(ExpiredCodeCleanup.class);

    private final JdbcClient jdbc;
    private final Clock clock;

    ExpiredCodeCleanup(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @EventListener(ApplicationReadyEvent.class)
    void deleteAtStartup() {
        deleteOldCodes("startup");
    }

    // Neon pauses after five idle minutes, so running a minute after the account purge shares its wake-up.
    @Scheduled(cron = "0 3 12 * * *", zone = "Asia/Manila")
    void deleteDaily() {
        deleteOldCodes("scheduled");
    }

    // Spring Boot stops the application when a startup listener throws, so no failure here may escape.
    private void deleteOldCodes(String trigger) {
        String operationId = UUID.randomUUID().toString();
        try {
            int deleted = jdbc.sql("delete from auth_challenges where created_at < :cutoff")
                .param("cutoff", clock.instant().minus(KEPT_FOR).atOffset(ZoneOffset.UTC))
                .update();
            LOG.atInfo()
                .addKeyValue("event.name", "account.email_code_cleanup")
                .addKeyValue("event.outcome", "success")
                .addKeyValue("operation.id", operationId)
                .addKeyValue("job.trigger", trigger)
                .addKeyValue("email_code.deleted", deleted)
                .log("Old email codes deleted");
        } catch (RuntimeException failure) {
            LOG.atWarn()
                .addKeyValue("event.name", "account.email_code_cleanup")
                .addKeyValue("event.outcome", "failure")
                .addKeyValue("event.reason", failure.getClass().getSimpleName())
                .addKeyValue(
                    "error.cause_type",
                    NestedExceptionUtils.getMostSpecificCause(failure).getClass().getSimpleName())
                .addKeyValue("operation.id", operationId)
                .addKeyValue("job.trigger", trigger)
                .log("Deleting old email codes failed; the next run will retry");
        }
    }
}
