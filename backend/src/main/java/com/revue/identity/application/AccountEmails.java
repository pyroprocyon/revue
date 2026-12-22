package com.revue.identity.application;

import com.revue.identity.domain.EmailAddress;
import java.util.UUID;

/**
 * Sends emails about an account in the background. Call it after the change has committed. A failed or lost email never
 * undoes the change.
 */
public interface AccountEmails {
    /** Whether Revue can send email. Without an API key it can't, and no code can be made or checked. */
    boolean available();

    void sendVerificationCode(VerificationCode code);

    void tell(UUID accountId, EmailAddress address, Notice notice);

    /** A finished change that the account's owner should hear about, in case someone else made it. */
    enum Notice {
        PASSWORD_CHANGED,
        EMAIL_REPLACED,
        EMAIL_REMOVED
    }
}
