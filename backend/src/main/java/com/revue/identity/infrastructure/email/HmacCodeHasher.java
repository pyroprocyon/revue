package com.revue.identity.infrastructure.email;

import com.revue.identity.application.CodeHasher;
import com.revue.identity.infrastructure.DerivedKey;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.HexFormat;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.SecretKey;

/** Derives its key from the email API key, so there is one secret to set. A new API key therefore ends every code. */
final class HmacCodeHasher implements CodeHasher {
    private final SecretKey key;

    HmacCodeHasher(String apiKey) {
        key = DerivedKey.of(apiKey, "revue email codes v1");
    }

    @Override
    public String hash(UUID challengeId, String code) {
        try {
            Mac mac = Mac.getInstance(DerivedKey.ALGORITHM);
            mac.init(key);
            return HexFormat.of().formatHex(mac.doFinal((challengeId + code).getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException failure) {
            throw new IllegalStateException("The email code could not be hashed", failure);
        }
    }
}
