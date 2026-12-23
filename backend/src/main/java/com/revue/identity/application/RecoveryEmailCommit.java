package com.revue.identity.application;

import com.revue.identity.domain.Account;
import com.revue.identity.domain.CodePurpose;
import com.revue.identity.domain.CodeUsage;
import com.revue.identity.domain.EmailAddress;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Changes an account's recovery address and codes under the account lock, at the session's credential version. */
@Service
public class RecoveryEmailCommit {
    private static final Duration CODE_LIFETIME = Duration.ofHours(24);

    private final LoginCommit login;
    private final RecoveryEmailStore store;
    private final CodeHasher hasher;
    private final Clock clock;

    public RecoveryEmailCommit(LoginCommit login, RecoveryEmailStore store, CodeHasher hasher, Clock clock) {
        this.login = login;
        this.store = store;
        this.hasher = hasher;
        this.clock = clock;
    }

    /** Makes a code for a new address. The verified address stays until the new one is confirmed. */
    @Transactional(timeout = 5)
    public VerificationCode propose(AccountSession.Identity identity, EmailAddress address) {
        Account account = login.lockActive(identity);
        if (address.equals(account.email())) {
            throw new IllegalArgumentException("That’s already your recovery email.");
        }
        return replaceCode(account, address);
    }

    /** Makes a code for a new address, unless the account already has a verified one, which only a password changes. */
    @Transactional(timeout = 5)
    public VerificationCode proposeFirst(AccountSession.Identity identity, EmailAddress address) {
        Account account = login.lockActive(identity);
        if (account.email() != null) {
            throw passwordRequired();
        }
        return replaceCode(account, address);
    }

    /** Makes a new code for the address that is still waiting. */
    @Transactional(timeout = 5)
    public VerificationCode renew(AccountSession.Identity identity) {
        Account account = login.lockActive(identity);
        EmailAddress waiting = store.addresses(account.id()).waiting();
        if (waiting == null) {
            throw codeEnded();
        }
        return replaceCode(account, waiting);
    }

    private VerificationCode replaceCode(Account account, EmailAddress address) {
        store.lockCodeUsage();
        Instant now = clock.instant();
        var refusal = store.codeUsage(account.id(), address, CodeUsage.startOfDay(now)).verificationRefusalAt(now);
        if (refusal.isPresent()) {
            throw limitReached(refusal.get());
        }
        store.endCodes(account.id(), CodePurpose.VERIFY_EMAIL, now);
        var code = new VerificationCode(UUID.randomUUID(), account.id(), address, CodeDigits.random());
        store.saveVerificationCode(
            code,
            hasher.hash(code.challengeId(), code.digits()),
            account.credentialVersion(),
            now,
            now.plus(CODE_LIFETIME));
        return code;
    }

    /** Attaches the address its code proved, and returns the address it replaced. */
    @Transactional
    public Optional<EmailAddress> confirm(AccountSession.Identity identity, RecoveryEmailStore.CountedTry proved) {
        Account account = login.lockActive(identity);
        Instant now = clock.instant();
        if (!store.useCode(proved.challengeId(), now)) {
            throw codeEnded();
        }
        store.saveAddress(account, proved.address(), now);
        store.endCodes(account.id(), CodePurpose.RESET_PASSWORD, now);
        return Optional.ofNullable(account.email());
    }

    /** Drops the waiting address, if there is one. */
    @Transactional
    public void cancel(AccountSession.Identity identity) {
        Account account = login.lockActive(identity);
        store.endCodes(account.id(), CodePurpose.VERIFY_EMAIL, clock.instant());
    }

    /** Removes the verified address, if there is one, and returns it. */
    @Transactional
    public Optional<EmailAddress> remove(AccountSession.Identity identity) {
        Account account = login.lockActive(identity);
        if (account.email() == null) {
            return Optional.empty();
        }
        store.removeAddress(account);
        store.endCodes(account.id(), CodePurpose.RESET_PASSWORD, clock.instant());
        return Optional.of(account.email());
    }

    static AccountProblem passwordRequired() {
        return new AccountProblem(AccountProblem.Kind.PASSWORD_REQUIRED, "Enter your password to add this email.");
    }

    static AccountProblem codeEnded() {
        return new AccountProblem(AccountProblem.Kind.CODE_ENDED, "That code has ended. Send a new one.");
    }

    static AccountProblem limitReached(CodeUsage.Refusal refusal) {
        return switch (refusal.limit()) {
            case LEARNER -> new AccountProblem(
                AccountProblem.Kind.TOO_MANY_CODES,
                "You can’t send another code yet. Try again later.",
                refusal.retryAfter());
            case WHOLE_APP -> new AccountProblem(
                AccountProblem.Kind.EMAIL_LIMIT_REACHED,
                "Revue has sent all its codes for today. Try again later.",
                refusal.retryAfter());
        };
    }
}
