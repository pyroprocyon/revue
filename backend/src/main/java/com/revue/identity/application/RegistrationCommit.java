package com.revue.identity.application;

import com.revue.identity.domain.Account;
import com.revue.identity.domain.PasswordHash;
import com.revue.identity.domain.Username;
import java.util.Objects;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Short commit boundary. Hashing, token preparation and delivery belong outside this transaction. */
@Service
public class RegistrationCommit {
    private final RegistrationStore store;
    private final SignupLimitStore limits;

    public RegistrationCommit(RegistrationStore store, SignupLimitStore limits) {
        this.store = store;
        this.limits = limits;
    }

    /** Atomically takes a place under the account cap and creates the username account. */
    @Transactional
    public Result registerUsername(UsernameRegistration prepared) {
        limits.lockedState().requireOpen();
        SignupConsent consent = prepared.consent();
        Account account = Account.registerUsername(
            UUID.randomUUID(),
            prepared.username(),
            consent == null ? null : consent.noticeVersion(),
            store.currentTime());
        String consentLineVersion = consent == null ? null : consent.lineVersion();
        if (prepared.username().isReserved()
            || !store.insertUsernameAccount(account, prepared.passwordHash(), consentLineVersion)) {
            throw new AccountProblem(
                AccountProblem.Kind.UNAVAILABLE_USERNAME,
                "That username is unavailable. Choose another or sign in");
        }
        return new Result(account.id(), account.credentialVersion());
    }

    /** Prehashed credentials for a username registration, with any consent versions its page sent. */
    public record UsernameRegistration(Username username, PasswordHash passwordHash, @Nullable SignupConsent consent) {
        public UsernameRegistration {
            Objects.requireNonNull(username);
            Objects.requireNonNull(passwordHash);
        }
    }

    /** A committed registration, not authentication authority or a learner session. */
    public record Result(UUID accountId, long credentialVersion) {
    }
}
