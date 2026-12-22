package com.revue.identity.application;

import com.revue.identity.domain.EmailAddress;
import java.util.UUID;

/** A new code and the address it goes to. Only its hash is stored, so this is the only place that holds the digits. */
public record VerificationCode(UUID challengeId, UUID accountId, EmailAddress address, String digits) {
    @Override
    public String toString() {
        return "VerificationCode[" + challengeId + "]";
    }
}
