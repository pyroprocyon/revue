package com.revue.identity.infrastructure.email;

import com.revue.identity.application.AccountEmails;
import com.revue.identity.application.VerificationCode;
import com.revue.identity.domain.EmailAddress;
import java.util.UUID;

/** Runs the app without email. Changes that would send a notice still succeed. */
final class EmailTurnedOff implements AccountEmails {
    @Override
    public boolean available() {
        return false;
    }

    @Override
    public void sendVerificationCode(VerificationCode code) {
        throw new IllegalStateException("A code was made while email is turned off");
    }

    @Override
    public void tell(UUID accountId, EmailAddress address, Notice notice) {
        // Nothing can be sent.
    }
}
