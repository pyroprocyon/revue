package com.revue.identity.infrastructure.email;

import com.revue.identity.application.CodeHasher;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.HexFormat;
import java.util.UUID;
import javax.crypto.KDF;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.spec.HKDFParameterSpec;

/** Derives its key from the email API key, so there is one secret to set. A new API key therefore ends every code. */
final class HmacCodeHasher implements CodeHasher {
    private static final String ALGORITHM = "HmacSHA256";
    private static final byte[] KEY_LABEL = "revue email codes v1".getBytes(StandardCharsets.US_ASCII);
    private static final int KEY_BYTES = 32;

    private final SecretKey key;

    HmacCodeHasher(String apiKey) {
        try {
            key = KDF.getInstance("HKDF-SHA256")
                .deriveKey(
                    ALGORITHM,
                    HKDFParameterSpec.ofExtract()
                        .addIKM(apiKey.getBytes(StandardCharsets.UTF_8))
                        .thenExpand(KEY_LABEL, KEY_BYTES));
        } catch (GeneralSecurityException failure) {
            throw new IllegalStateException("The key for email codes could not be derived", failure);
        }
    }

    @Override
    public String hash(UUID challengeId, String code) {
        try {
            Mac mac = Mac.getInstance(ALGORITHM);
            mac.init(key);
            return HexFormat.of().formatHex(mac.doFinal((challengeId + code).getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException failure) {
            throw new IllegalStateException("The email code could not be hashed", failure);
        }
    }
}
