package com.revue.identity.application;

import com.revue.identity.domain.Account;
import com.revue.identity.domain.DeletionRequest;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Schedules and cancels an account's deletion under the account lock, which the purge takes too. */
@Service
public class DeletionCommit {
    private final AccountQueries accounts;
    private final AccountDeletionStore store;
    private final Clock clock;
    private final SharedDecks sharedDecks;

    public DeletionCommit(AccountQueries accounts, AccountDeletionStore store, Clock clock, SharedDecks sharedDecks) {
        this.accounts = accounts;
        this.store = store;
        this.clock = clock;
        this.sharedDecks = sharedDecks;
    }

    /** Returns the request already waiting, so two requests sent together get the same deadline. */
    @Transactional
    public DeletionRequest schedule(UUID accountId, long provedVersion) {
        Account account = accounts.lock(accountId).orElseThrow(LoginCommit::rejected).account();
        sharedDecks.ownerChanged(accountId);
        if (account.deletion() != null) {
            return account.deletion();
        }
        if (account.credentialVersion() != provedVersion) {
            throw LoginCommit.rejected();
        }
        Instant now = databasePrecisionNow();
        Account pending = account.scheduleDeletion(UUID.randomUUID(), now);
        store.saveScheduled(account, pending, now);
        return Objects.requireNonNull(pending.deletion());
    }

    /** Returns the identity to sign in, or nothing when the restored account may not sign in, as when suspended. */
    @Transactional
    public Optional<AccountSession.Identity> cancel(DeletionRecovery recovery) {
        Account account = accounts.lock(recovery.accountId())
            .map(AccountQueries.Credentials::account)
            .filter(locked -> stillProves(recovery, locked))
            .orElseThrow(DeletionCommit::recoveryEnded);
        Instant now = databasePrecisionNow();
        if (account.purgeEligibleAt(now)) {
            throw deadlinePassed();
        }
        Account restored = account.cancelDeletion(recovery.requestId(), recovery.credentialVersion(), now);
        store.saveCancelled(account, restored, now);
        sharedDecks.ownerChanged(restored.id());
        return restored.accessAt(now) == Account.Access.ACTIVE
            ? Optional.of(new AccountSession.Identity(restored.id(), restored.credentialVersion()))
            : Optional.empty();
    }

    private static boolean stillProves(DeletionRecovery recovery, Account account) {
        return account.deletion() != null
            && account.deletion().id().equals(recovery.requestId())
            && account.credentialVersion() == recovery.credentialVersion();
    }

    static AccountProblem recoveryEnded() {
        return new AccountProblem(
            AccountProblem.Kind.DELETION_RECOVERY_REQUIRED,
            "Sign in again to see or cancel your account deletion.");
    }

    static AccountProblem deadlinePassed() {
        return new AccountProblem(
            AccountProblem.Kind.DELETION_DEADLINE_PASSED,
            "The time to cancel has passed, so this account can’t be recovered.");
    }

    // PostgreSQL keeps microseconds, so a finer time would show a different deadline now than when it is read back.
    private Instant databasePrecisionNow() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
