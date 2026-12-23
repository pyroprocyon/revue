package com.revue.identity.application;

import com.revue.identity.domain.EmailAddress;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;

/**
 * Sends emails about an account in the background. Call it after the change has committed. A failed or lost email never
 * undoes the change.
 */
public interface AccountEmails {
    /** Whether Revue can send email. Without an API key it can't, and no code can be made or checked. */
    boolean available();

    default void requireAvailable() {
        if (!available()) {
            throw new AccountProblem(
                AccountProblem.Kind.EMAIL_UNAVAILABLE,
                "Revue can’t send emails right now. Try again later.");
        }
    }

    boolean hasRoom();

    void sendVerificationCode(VerificationCode code);

    /**
     * Makes the code in the background, just before sending it, so the caller's time doesn't show that the account
     * exists. An account that already waits here isn't added again.
     */
    void sendResetCode(UUID accountId, Supplier<Optional<ResetCode>> makeCode);

    void tell(UUID accountId, EmailAddress address, Notice notice);

    /** A finished change that the account's owner should hear about, in case someone else made it. */
    enum Notice {
        PASSWORD_CHANGED,
        EMAIL_REPLACED,
        EMAIL_REMOVED
    }
}
