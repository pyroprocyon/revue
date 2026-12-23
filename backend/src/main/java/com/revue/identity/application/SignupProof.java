package com.revue.identity.application;

import java.time.Duration;
import java.time.Instant;

/**
 * Proof that this browser just created the account, and so chose its password. It allows sending a code to the
 * account's first recovery email without asking for that password again. An ordinary sign-in never creates one, or
 * anyone holding an unlocked phone could add their own address and take the account over.
 */
public record SignupProof(AccountSession.Identity identity, Instant expiresAt) {
    public static final Duration LIFETIME = Duration.ofMinutes(10);

    boolean covers(AccountSession.Identity current, Instant now) {
        return identity.equals(current) && now.isBefore(expiresAt);
    }
}
