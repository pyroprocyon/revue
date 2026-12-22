package com.revue.identity.application;

import java.util.UUID;

/** Hashes codes with a secret key, because a plain hash of eight digits can be reversed in seconds. */
public interface CodeHasher {
    String hash(UUID challengeId, String code);
}
