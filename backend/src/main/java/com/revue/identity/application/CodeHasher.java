package com.revue.identity.application;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.UUID;

/** Hashes codes with a secret key, because a plain hash of eight digits can be reversed in seconds. */
public interface CodeHasher {
    String hash(UUID challengeId, String code);

    /** Takes the same time wherever the two hashes differ, so the time can't help anyone guess. */
    default boolean matches(UUID challengeId, String code, String storedHash) {
        return MessageDigest.isEqual(
            storedHash.getBytes(StandardCharsets.US_ASCII),
            hash(challengeId, code).getBytes(StandardCharsets.US_ASCII));
    }
}
