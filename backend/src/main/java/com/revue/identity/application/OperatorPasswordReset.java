package com.revue.identity.application;

import com.revue.identity.domain.Account;
import com.revue.identity.domain.PasswordPolicy;
import com.revue.identity.domain.Username;
import org.springframework.stereotype.Service;

/** Replaces the credentials of a pilot account after the operator verifies the learner's identity. */
@Service
public class OperatorPasswordReset {
    private final AccountQueries accounts;
    private final PasswordHasher hasher;
    private final PasswordResetStore store;

    /** Creates the operator use case with the same password rules and storage format as sign-in. */
    public OperatorPasswordReset(AccountQueries accounts, PasswordHasher hasher, PasswordResetStore store) {
        this.accounts = accounts;
        this.hasher = hasher;
        this.store = store;
    }

    /**
     * Resets a username account that isn't suspended and invalidates all prior credential versions. An account waiting
     * for deletion can be reset until its deadline, and the learner must still cancel before that deadline.
     */
    public void reset(String rawUsername, String password) {
        Username username = new Username(rawUsername);
        PasswordPolicy.validateNew(username, password);
        var credentials = accounts.byUsername(username)
            .orElseThrow(() -> new IllegalStateException("No account matches that username"));
        Account account = credentials.account();
        if (account.suspendedAt() != null) {
            throw new IllegalStateException("This account is ineligible for password recovery");
        }
        if (hasher.matches(password, credentials.hash())) {
            throw new IllegalArgumentException("Choose a password different from the current one");
        }
        var replaced = store.replace(
            account.id(),
            account.credentialVersion(),
            hasher.encode(password),
            PasswordResetStore.ReplacedBy.OPERATOR);
        if (replaced.isEmpty()) {
            throw new IllegalStateException(
                "The account changed or its deletion deadline passed. Verify its state before retrying");
        }
    }
}
