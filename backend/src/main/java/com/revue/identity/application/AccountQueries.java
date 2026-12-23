package com.revue.identity.application;

import com.revue.identity.domain.Account;
import com.revue.identity.domain.DeletionRequest;
import com.revue.identity.domain.EmailAddress;
import com.revue.identity.domain.PasswordHash;
import com.revue.identity.domain.Username;
import java.util.Optional;
import java.util.UUID;

/** Reads account credentials and locks accounts for transactional eligibility checks. */
public interface AccountQueries {
    /** Finds the account and encoded credentials for a canonical username. */
    Optional<Credentials> byUsername(Username username);

    Optional<Credentials> byVerifiedEmail(EmailAddress email);

    /** Finds the username if the account still permits access at the session's credential version. */
    Optional<Username> sessionUsername(UUID id, long credentialVersion);

    /** Finds the deletion the account is waiting for, if its credentials haven't changed since that version. */
    Optional<DeletionRequest> pendingDeletion(UUID id, long credentialVersion);

    /** Locks and returns an account's current credentials within the caller's transaction. */
    Optional<Credentials> lock(UUID id);

    /** Account state and encoded credentials with redacted diagnostic output. */
    record Credentials(Account account, PasswordHash hash) {
        @Override
        public String toString() {
            return "Credentials[redacted]";
        }
    }
}
