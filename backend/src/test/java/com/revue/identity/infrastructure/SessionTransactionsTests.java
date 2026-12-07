package com.revue.identity.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.springframework.session.MapSession;
import org.springframework.session.MapSessionRepository;
import org.springframework.session.SessionRepository;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionOperations;
import org.springframework.transaction.support.TransactionSynchronizationManager;

class SessionTransactionsTests {
    private final List<String> transactionsUsed = new ArrayList<>();
    private final SessionTransactions transactions = new SessionTransactions(recording("jdbc"), recording("jpa"));
    private final MapSessionRepository store = new MapSessionRepository(new ConcurrentHashMap<>());

    @Test
    void lookupsSkipTheTransactionAndSavesKeepTheirs() {
        var sessions = new TouchThrottlingSessionRepository(new TransactionalSessions(), Duration.ofMinutes(5));
        var created = sessions.createSession();
        sessions.save(created);
        assertThat(transactionsUsed).containsExactly("jdbc");

        transactionsUsed.clear();
        assertThat(sessions.findById(created.getId())).isNotNull();
        assertThat(transactionsUsed).isEmpty();
    }

    @Test
    void lookupsInsideAnActualTransactionKeepSpringSessionsDefault() {
        TransactionSynchronizationManager.setActualTransactionActive(true);
        try {
            assertThat(SessionTransactions.lookup(new TransactionalSessions(), "missing")).isNull();
        } finally {
            TransactionSynchronizationManager.setActualTransactionActive(false);
        }
        assertThat(transactionsUsed).containsExactly("jpa");
    }

    private TransactionOperations recording(String name) {
        return new TransactionOperations() {
            @Override
            public <T extends @Nullable Object> T execute(TransactionCallback<T> action) {
                transactionsUsed.add(name);
                return action.doInTransaction(new SimpleTransactionStatus());
            }
        };
    }

    private final class TransactionalSessions implements SessionRepository<MapSession> {
        @Override
        public MapSession createSession() {
            return store.createSession();
        }

        @Override
        public void save(MapSession session) {
            transactions.executeWithoutResult(status -> store.save(session));
        }

        @Override
        public @Nullable MapSession findById(String id) {
            return transactions.execute(status -> store.findById(id));
        }

        @Override
        public void deleteById(String id) {
            transactions.executeWithoutResult(status -> store.deleteById(id));
        }
    }
}
