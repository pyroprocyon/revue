package com.revue.identity.application;

import com.revue.identity.domain.Account;
import java.time.Clock;
import java.time.Instant;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Rechecks account eligibility and the proved credential version under a database lock. */
@Service
public class LoginCommit {
    private final AccountQueries accounts;
    private final Clock clock;

    public LoginCommit(AccountQueries accounts, Clock clock) {
        this.accounts = accounts;
        this.clock = clock;
    }

    /** Confirms that the account is still active at the exact credential version proved before this transaction. */
    @Transactional
    public AccountSession.Identity confirm(UUID accountId, long provedVersion) {
        return new AccountSession.Identity(lockActiveAtVersion(accountId, provedVersion).id(), provedVersion);
    }

    /** Locks the account for the caller's transaction if this session may still change it. */
    @Transactional(propagation = Propagation.MANDATORY)
    public Account lockActive(AccountSession.Identity session) {
        return lockActiveAtVersion(session.accountId(), session.credentialVersion());
    }

    /**
     * Decides what a correct password allows. After the deletion deadline, an account that isn't purged yet is rejected
     * like one that doesn't exist.
     */
    @Transactional
    public Confirmation confirmSignIn(UUID accountId, long provedVersion) {
        Account account = lockAtVersion(accountId, provedVersion);
        Instant now = clock.instant();
        if (account.accessAt(now) == Account.Access.ACTIVE) {
            return new SignedIn(new AccountSession.Identity(account.id(), provedVersion));
        }
        var deletion = account.cancellableDeletionAt(now).orElseThrow(LoginCommit::rejected);
        return new WaitingForDeletion(
            new DeletionRecovery(account.id(), deletion.id(), provedVersion, now.plus(DeletionRecovery.LIFETIME)));
    }

    private Account lockActiveAtVersion(UUID accountId, long provedVersion) {
        Account account = lockAtVersion(accountId, provedVersion);
        if (account.accessAt(clock.instant()) != Account.Access.ACTIVE) {
            throw rejected();
        }
        return account;
    }

    private Account lockAtVersion(UUID accountId, long provedVersion) {
        return accounts.lock(accountId)
            .map(AccountQueries.Credentials::account)
            .filter(account -> account.credentialVersion() == provedVersion)
            .orElseThrow(LoginCommit::rejected);
    }

    /** What a correct password allows. */
    public sealed interface Confirmation {
    }

    /** The account may start an ordinary learner session. */
    public record SignedIn(AccountSession.Identity identity) implements Confirmation {
    }

    /** The account may only see and cancel its deletion. */
    public record WaitingForDeletion(DeletionRecovery recovery) implements Confirmation {
    }

    static AccountProblem rejected() {
        return new AccountProblem(AccountProblem.Kind.INVALID_CREDENTIALS, "Username, email or password is incorrect");
    }
}
