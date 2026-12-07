package com.revue.identity.infrastructure.persistence;

import com.revue.identity.application.AccountQueries;
import java.util.UUID;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionOperations;

/**
 * Hibernate 7.4 builds the entity-lock plan on first use without synchronization, so ratings arriving together on a
 * newly started instance each built it and slowed the first burst. This builds it once before the server accepts
 * requests. The image's training run has no database, so it turns this off.
 */
@Component
@ConditionalOnBooleanProperty(name = "revue.account-lock.warm-up", matchIfMissing = true)
class AccountLockWarmUp implements SmartInitializingSingleton {
    private static final UUID NO_ACCOUNT = new UUID(0, 0);
    private final AccountQueries accounts;
    private final TransactionOperations transactions;

    AccountLockWarmUp(AccountQueries accounts, TransactionOperations transactions) {
        this.accounts = accounts;
        this.transactions = transactions;
    }

    @Override
    public void afterSingletonsInstantiated() {
        transactions.executeWithoutResult(_ -> accounts.lock(NO_ACCOUNT));
    }
}
