package com.revue.reviews.infrastructure.persistence;

import com.revue.reviews.infrastructure.persistence.JdbcDeckStore.ExpiredDeletion;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import org.jspecify.annotations.Nullable;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionException;
import org.springframework.transaction.support.TransactionTemplate;

/** Removes expired private decks daily without polling a sleeping database. */
@Component
public class ExpiredDeckCleanup {
    private static final int BATCH_SIZE = 100;
    private final JdbcDeckStore decks;
    private final Clock clock;
    private final TransactionTemplate transactions;

    public ExpiredDeckCleanup(JdbcDeckStore decks, Clock clock, PlatformTransactionManager transactionManager) {
        this.decks = decks;
        this.clock = clock;
        this.transactions = new TransactionTemplate(transactionManager);
    }

    @Scheduled(cron = "0 5 12 * * *", zone = "Asia/Manila")
    public void purgeExpired() {
        var started = clock.instant();
        @Nullable
        ExpiredDeletion after = null;
        List<ExpiredDeletion> batch;
        do {
            try {
                batch = decks.expiredDeletions(started, after, BATCH_SIZE);
            } catch (DataAccessException failure) {
                logFailure(failure, "scan");
                return;
            }
            for (var deletion : batch) {
                purge(deletion, started);
                after = deletion;
            }
        } while (batch.size() == BATCH_SIZE);
    }

    private void purge(ExpiredDeletion deletion, Instant started) {
        try {
            transactions.executeWithoutResult(_ -> decks.purgeDeletion(deletion, started));
        } catch (DataAccessException | TransactionException failure) {
            logFailure(failure, deletion.requestId());
        }
    }

    private static void logFailure(RuntimeException failure, Object operation) {
        LoggerFactory.getLogger(ExpiredDeckCleanup.class)
            .atWarn()
            .addKeyValue("event.name", "deck.deletion_cleanup")
            .addKeyValue("event.outcome", "failure")
            .addKeyValue("event.reason", failure.getClass().getSimpleName())
            .addKeyValue("entity.id", operation)
            .log("Expired deck cleanup will retry on the next run");
    }
}
