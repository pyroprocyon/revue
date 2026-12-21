package com.revue.identity.application;

import com.revue.identity.domain.Account;
import java.time.Instant;

/** Saves deletion changes with their journal rows. All methods run in the caller's transaction. */
public interface AccountDeletionStore {
    void saveScheduled(Account before, Account after, Instant scheduledAt);

    void saveCancelled(Account before, Account after, Instant cancelledAt);
}
