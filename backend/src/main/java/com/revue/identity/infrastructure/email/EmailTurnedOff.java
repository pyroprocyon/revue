package com.revue.identity.infrastructure.email;

import com.revue.identity.application.ResetCode;
import com.revue.identity.application.VerificationCode;
import com.revue.identity.domain.EmailAddress;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;

/** Runs the app without email. Changes that would send a notice still succeed. */
final class EmailTurnedOff implements Emails {
    @Override
    public boolean available() {
        return false;
    }

    @Override
    public boolean hasRoom() {
        return false;
    }

    @Override
    public void sendVerificationCode(VerificationCode code) {
        throw codeWithoutEmail();
    }

    @Override
    public void sendResetCode(UUID accountId, Supplier<Optional<ResetCode>> makeCode) {
        throw codeWithoutEmail();
    }

    private static IllegalStateException codeWithoutEmail() {
        return new IllegalStateException("A code was requested while email is turned off");
    }

    @Override
    public boolean canSend() {
        return false;
    }

    @Override
    public boolean sendToMaintainer(String subject, List<Part> parts, String closing) {
        return false;
    }

    @Override
    public void tell(UUID accountId, EmailAddress address, Notice notice) {
        // Nothing can be sent.
    }
}
