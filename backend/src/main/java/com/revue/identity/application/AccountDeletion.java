package com.revue.identity.application;

import com.revue.identity.domain.DeletionRequest;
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
    private final PasswordProof proof;
    private final AccountSession session;
    private final Clock clock;

    public AccountDeletion(
        AccountQueries accounts,
        AccountService signedInAccount,
        DeletionCommit deletion,
        PasswordProof proof,
        AccountSession session,
        Clock clock) {
        this.accounts = accounts;
        this.signedInAccount = signedInAccount;
        this.deletion = deletion;
        this.proof = proof;
        this.session = session;
        this.clock = clock;
    }

    /** Schedules the deletion after a fresh password check and signs this browser out. */
    public Scheduled request(AccountService.EligibleAccount account, String password) {
        long provedVersion = proof.prove(new Username(account.profile().username()), password, version -> version);
        DeletionRequest scheduled = deletion.schedule(account.identity().accountId(), provedVersion);
        session.clear();
        return new Scheduled(scheduled.id(), scheduled.purgeAfter());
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

    /** The request identity and the time from which the account can be erased. */
    public record Scheduled(UUID requestId, Instant purgeAfter) {
    }

    /** The time until which the learner can still cancel. */
    public record Pending(Instant purgeAfter) {
    }
}
