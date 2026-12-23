package com.revue.identity.application;

import com.revue.identity.domain.EmailAddress;
import com.revue.identity.domain.Username;
import java.util.UUID;

/**
 * A new code that lets its account set a new password. Only its hash is stored, so this is the only place that holds
 * the digits. The username goes in the email, for a learner who forgot it.
 */
public record ResetCode(UUID challengeId, UUID accountId, EmailAddress address, Username username, String digits) {
    @Override
    public String toString() {
        return "ResetCode[" + challengeId + "]";
    }
}
