package com.revue.identity.application;

import com.revue.identity.domain.DeletionRequest;
import com.revue.identity.domain.PasswordPolicy;
import com.revue.identity.domain.Username;
import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;

/** Lets a learner delete their account, and see or cancel the deletion until its deadline. */
@Service
public class AccountDeletion {
    private final AccountQueries accounts;
    private final AccountService signedInAccount;
    private final DeletionCommit deletion;
    private final PasswordHasher hasher;
    private final AuthenticationAdmission admission;
    private final AccountSession session;
    private final Clock clock;

    public AccountDeletion(
        AccountQueries accounts,
        AccountService signedInAccount,
        DeletionCommit deletion,
        PasswordHasher hasher,
        AuthenticationAdmission admission,
        AccountSession session,
        Clock clock) {
        this.accounts = accounts;
        this.signedInAccount = signedInAccount;
        this.deletion = deletion;
        this.hasher = hasher;
        this.admission = admission;
        this.session = session;
        this.clock = clock;
    }

    /** Schedules the deletion after a fresh password check and signs this browser out. */
    public Scheduled request(AccountService.EligibleAccount account, String password) {
        long provedVersion = provePassword(new Username(account.profile().username()), password);
        DeletionRequest scheduled = deletion.schedule(account.identity().accountId(), provedVersion);
        session.clear();
        return new Scheduled(scheduled.id(), scheduled.purgeAfter());
    }

    /** Uses the sign-in limit, so a stolen session can't guess the password faster than the sign-in form can. */
    private long provePassword(Username username, String password) {
        try {
            PasswordPolicy.validateExisting(password);
        } catch (IllegalArgumentException _) {
            throw wrongPassword();
        }
        try (var _ = admission.enter(username.value())) {
            var stored = accounts.byUsername(username).orElseThrow(LoginCommit::rejected);
            if (!hasher.matches(password, stored.hash())) {
                throw wrongPassword();
            }
            return stored.account().credentialVersion();
        }
    }

    /** Returns the deletion this browser may cancel, and refuses one past its deadline as the cancellation does. */
    public Pending pending() {
        var waiting = session.deletionRecovery()
            .flatMap(recovery -> accounts.pendingDeletion(recovery.accountId(), recovery.credentialVersion()))
            .orElseThrow(DeletionCommit::recoveryEnded);
        if (!clock.instant().isBefore(waiting.purgeAfter())) {
            throw DeletionCommit.deadlinePassed();
        }
        return new Pending(waiting.purgeAfter());
    }

    /** Cancels the deletion and signs in, unless the account was also suspended. */
    public Optional<AccountService.Profile> cancel() {
        var recovery = session.deletionRecovery().orElseThrow(DeletionCommit::recoveryEnded);
        var identity = deletion.cancel(recovery);
        if (identity.isEmpty()) {
            session.endDeletionRecovery();
            return Optional.empty();
        }
        session.establish(identity.get());
        return Optional.of(signedInAccount.current());
    }

    private static AccountProblem wrongPassword() {
        return new AccountProblem(AccountProblem.Kind.WRONG_PASSWORD, "That password is incorrect.");
    }

    /** The request identity and the time from which the account can be erased. */
    public record Scheduled(UUID requestId, Instant purgeAfter) {
    }

    /** The time until which the learner can still cancel. */
    public record Pending(Instant purgeAfter) {
    }
}
