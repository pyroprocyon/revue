package com.revue.identity.application;

import com.revue.identity.domain.EmailAddress;
import com.revue.identity.domain.Username;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;

/** Lets a signed-in learner add, confirm, change and remove the email that can recover their account. */
@Service
public class RecoveryEmail {
    private final PasswordProof proof;
    private final RecoveryEmailCommit commit;
    private final RecoveryEmailStore store;
    private final CodeHasher hasher;
    private final AccountEmails emails;
    private final Clock clock;

    public RecoveryEmail(
        PasswordProof proof,
        RecoveryEmailCommit commit,
        RecoveryEmailStore store,
        CodeHasher hasher,
        AccountEmails emails,
        Clock clock) {
        this.proof = proof;
        this.commit = commit;
        this.store = store;
        this.hasher = hasher;
        this.emails = emails;
        this.clock = clock;
    }

    public State state(AccountService.EligibleAccount account) {
        var addresses = store.addresses(account.identity().accountId());
        return new State(emails.available(), text(addresses.verified()), text(addresses.waiting()));
    }

    /** Sends a code to a new address after a fresh password check. */
    public void propose(AccountService.EligibleAccount account, String password, String rawAddress) {
        requireEmail();
        var address = new EmailAddress(rawAddress);
        requirePassword(account, password);
        emails.sendVerificationCode(commit.propose(account.identity(), address));
    }

    /** Sends a new code to the waiting address. */
    public void resend(AccountService.EligibleAccount account) {
        requireEmail();
        emails.sendVerificationCode(commit.renew(account.identity()));
    }

    /**
     * Confirms the waiting address. An address that another account already has is refused only after the right code,
     * so nobody can use this to look up who has an account.
     */
    public State confirm(AccountService.EligibleAccount account, String code) {
        requireEmail();
        var counted = store.countTry(account.identity(), clock.instant()).orElseThrow(RecoveryEmailCommit::codeEnded);
        if (!sameHash(counted.hash(), hasher.hash(counted.challengeId(), code))) {
            throw counted.last() ? RecoveryEmailCommit.codeEnded() : wrongCode();
        }
        commit.confirm(account.identity(), counted)
            .ifPresent(replaced -> tell(account, replaced, AccountEmails.Notice.EMAIL_REPLACED));
        return new State(true, counted.address().value(), null);
    }

    /** Drops the waiting address. It asks for no password, because it gives nobody access. */
    public void cancel(AccountService.EligibleAccount account) {
        commit.cancel(account.identity());
    }

    /** Removes the verified address after a fresh password check. A waiting address stays. */
    public void remove(AccountService.EligibleAccount account, String password) {
        requirePassword(account, password);
        commit.remove(account.identity())
            .ifPresent(removed -> tell(account, removed, AccountEmails.Notice.EMAIL_REMOVED));
    }

    private void requireEmail() {
        if (!emails.available()) {
            throw new AccountProblem(
                AccountProblem.Kind.EMAIL_UNAVAILABLE,
                "Revue can’t send emails right now. Try again later.");
        }
    }

    private void requirePassword(AccountService.EligibleAccount account, String password) {
        proof.prove(new Username(account.profile().username()), password, version -> version);
    }

    private void tell(AccountService.EligibleAccount account, EmailAddress address, AccountEmails.Notice notice) {
        emails.tell(account.identity().accountId(), address, notice);
    }

    private static boolean sameHash(String stored, String offered) {
        return MessageDigest
            .isEqual(stored.getBytes(StandardCharsets.US_ASCII), offered.getBytes(StandardCharsets.US_ASCII));
    }

    private static AccountProblem wrongCode() {
        return new AccountProblem(
            AccountProblem.Kind.CODE_NOT_ACCEPTED,
            "That code isn’t right. Use the one in the newest email.");
    }

    private static @Nullable String text(@Nullable EmailAddress address) {
        return address == null ? null : address.value();
    }

    /** Whether email is on, the address that can recover the account, and the one still waiting for its code. */
    public record State(boolean available, @Nullable String verified, @Nullable String waiting) {
        @Override
        public String toString() {
            return "State[redacted]";
        }
    }
}
