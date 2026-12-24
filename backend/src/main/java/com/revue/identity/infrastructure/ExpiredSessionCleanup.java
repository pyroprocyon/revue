package com.revue.identity.infrastructure;

import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DataAccessException;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.session.jdbc.JdbcIndexedSessionRepository;
import org.springframework.transaction.TransactionException;

/**
 * Deletes expired session rows at startup, daily at noon, Manila time, and after a sign-in to an account that waits
 * for deletion.
 *
 * <p>Spring Session's own cleanup queries PostgreSQL every minute, so the free Neon database would never pause. {@code
 * spring.session.jdbc.cleanup-cron=-} turns it off. Noon falls inside the hours when the uptime monitor keeps the app
 * awake. An expired session already stops working when it expires, because Spring Session checks the expiry on each
 * read. This job only removes the rows.
 */
@Configuration(proxyBeanMethods = false)
@EnableScheduling
class ExpiredSessionCleanup {

    private static final String DAILY_CRON = "0 0 12 * * *";

    private static final String ZONE = "Asia/Manila";

    private static final Logger LOG = LoggerFactory.getLogger(ExpiredSessionCleanup.class);

    private final JdbcIndexedSessionRepository sessions;

    ExpiredSessionCleanup(JdbcIndexedSessionRepository sessions) {
        this.sessions = sessions;
    }

    @EventListener(ApplicationReadyEvent.class)
    void deleteAtStartup() {
        runJob("startup");
    }

    @Scheduled(cron = DAILY_CRON, zone = ZONE)
    void deleteDaily() {
        runJob("scheduled");
    }

    /**
     * These sessions end after ten idle minutes and belong to no signed-in account, so {@link StoredSessionLimit} can't
     * count them. A script could otherwise pile them up until noon.
     */
    void deleteAfterDeletionSignIn() {
        deleteExpiredSessions("deletion_sign_in");
    }

    private void runJob(String trigger) {
        try (var _ = MDC.putCloseable("operation.id", UUID.randomUUID().toString())) {
            deleteExpiredSessions(trigger);
        }
    }

    private void deleteExpiredSessions(String trigger) {
        try {
            sessions.cleanUpExpiredSessions();
        } catch (DataAccessException | TransactionException ex) {
            LOG.atWarn()
                .addKeyValue("event.name", "session.cleanup")
                .addKeyValue("event.outcome", "failure")
                .addKeyValue("event.reason", ex.getClass().getSimpleName())
                .addKeyValue("error.cause_type", ex.getMostSpecificCause().getClass().getSimpleName())
                .addKeyValue("job.trigger", trigger)
                .log("Expired-session cleanup failed; the next scheduled run will retry");
            return;
        }
        LOG.atInfo()
            .addKeyValue("event.name", "session.cleanup")
            .addKeyValue("event.outcome", "success")
            .addKeyValue("job.trigger", trigger)
            .log("Expired-session cleanup finished");
    }
}
