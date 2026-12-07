package com.revue.reviews.infrastructure.persistence;

import com.revue.reviews.infrastructure.persistence.JdbcDeckStore.ExpiredCardDeletion;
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

/** Removes expired private decks and cards daily without polling a sleeping database. */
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

    // Neon pauses after five idle minutes, so running a minute after the session cleanup shares its wake-up.
    @Scheduled(cron = "0 1 12 * * *", zone = "Asia/Manila")
    public void purgeExpired() {
        var started = clock.instant();
        purgeDecks(started);
        purgeCards(started);
    }

    private void purgeDecks(Instant started) {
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
                purge(deletion.requestId(), () -> decks.purgeDeletion(deletion, started));
                after = deletion;
            }
        } while (batch.size() == BATCH_SIZE);
    }

    private void purgeCards(Instant started) {
        @Nullable
        ExpiredCardDeletion after = null;
        List<ExpiredCardDeletion> batch;
        do {
            try {
                batch = decks.expiredCardDeletions(started, after, BATCH_SIZE);
            } catch (DataAccessException failure) {
                logFailure(failure, "scan cards");
                return;
            }
            for (var deletion : batch) {
                purge(deletion.requestId(), () -> decks.purgeCardDeletion(deletion, started));
                after = deletion;
            }
        } while (batch.size() == BATCH_SIZE);
    }

    private void purge(Object id, Runnable task) {
        try {
            transactions.executeWithoutResult(_ -> task.run());
        } catch (DataAccessException | TransactionException failure) {
            logFailure(failure, id);
        }
    }

    private static void logFailure(RuntimeException failure, Object operation) {
        LoggerFactory.getLogger(ExpiredDeckCleanup.class)
            .atWarn()
            .addKeyValue("event.name", "deck.deletion_cleanup")
            .addKeyValue("event.outcome", "failure")
            .addKeyValue("event.reason", failure.getClass().getSimpleName())
            .addKeyValue("entity.id", operation)
            .log("Expired deletion cleanup will retry on the next run");
    }
}
