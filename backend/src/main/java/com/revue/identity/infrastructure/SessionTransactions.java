package com.revue.identity.infrastructure;

import org.jspecify.annotations.Nullable;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionOperations;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * The JPA transaction manager shares its connection without marking it as a transaction, so inside a JPA transaction
 * the JDBC manager would reuse that connection and commit the caller's work. Session work there keeps Spring Session's
 * default, which suspends the caller.
 *
 * <p>Spring Session's lookup runs one query, and for an expired session one delete, so it needs no transaction.
 */
final class SessionTransactions implements TransactionOperations {
    private static final ScopedValue<Boolean> LOOKUP = ScopedValue.newInstance();
    private final TransactionOperations jdbc;
    private final TransactionOperations jpa;

    SessionTransactions(TransactionOperations jdbc, TransactionOperations jpa) {
        this.jdbc = jdbc;
        this.jpa = jpa;
    }

    static <S extends Session> @Nullable S lookup(SessionRepository<S> sessions, String id) {
        return ScopedValue.where(LOOKUP, Boolean.TRUE).call(() -> sessions.findById(id));
    }

    @Override
    public <T extends @Nullable Object> T execute(TransactionCallback<T> action) {
        if (TransactionSynchronizationManager.isActualTransactionActive()) {
            return jpa.execute(action);
        }
        return (LOOKUP.isBound() ? TransactionOperations.withoutTransaction() : jdbc).execute(action);
    }
}
