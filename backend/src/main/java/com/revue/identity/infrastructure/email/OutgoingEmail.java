package com.revue.identity.infrastructure.email;

import com.revue.identity.application.AccountEmails.Notice;
import com.revue.identity.application.ResetCode;
import com.revue.identity.application.VerificationCode;
import com.revue.identity.domain.EmailAddress;
import java.util.Locale;
import java.util.UUID;

/**
 * One email waiting to be sent.
 *
 * @param id the challenge of an emailed code, or a new ID for a notice. The email service uses it to recognize a retry.
 */
record OutgoingEmail(UUID id, UUID accountId, String kind, boolean holdsCode, EmailAddress to, EmailText text) {
    static OutgoingEmail of(VerificationCode code) {
        return new OutgoingEmail(
            code.challengeId(),
            code.accountId(),
            "verify_email",
            true,
            code.address(),
            EmailText.verification(code.digits()));
    }

    static OutgoingEmail of(ResetCode code) {
        return new OutgoingEmail(
            code.challengeId(),
            code.accountId(),
            "reset_password",
            true,
            code.address(),
            EmailText.passwordReset(code.username(), code.digits()));
    }

    static OutgoingEmail of(UUID accountId, EmailAddress address, Notice notice) {
        return new OutgoingEmail(
            UUID.randomUUID(),
            accountId,
            notice.name().toLowerCase(Locale.ROOT),
            false,
            address,
            EmailText.notice(notice));
    }
}
