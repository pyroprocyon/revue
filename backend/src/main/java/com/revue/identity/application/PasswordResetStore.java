package com.revue.identity.application;

import com.revue.identity.domain.PasswordHash;
import java.util.UUID;

/** Changes credentials only while the account is still eligible and at the expected version. */
public interface PasswordResetStore {
    /**
     * Saves the new hash, advances the credential version by one and clears the restore-time reset requirement. Refuses
     * an account whose deletion deadline has passed by the database's clock, because the operator's own may be wrong.
     */
    boolean replace(UUID accountId, long expectedVersion, PasswordHash replacement, ReplacedBy replacedBy);

    /** Decides whether the log keeps {@code account.password_changed} or {@code account.password_reset}. */
    enum ReplacedBy {
        LEARNER,
        OPERATOR
    }
}
