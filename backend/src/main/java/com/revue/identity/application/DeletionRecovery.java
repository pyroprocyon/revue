package com.revue.identity.application;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

/**
 * Proof that this browser gave the password of an account waiting for deletion. It allows seeing the deadline and
 * cancelling that one request, and nothing else.
 */
public record DeletionRecovery(UUID accountId, UUID requestId, long credentialVersion, Instant expiresAt) {
    public static final Duration LIFETIME = Duration.ofMinutes(10);
}
