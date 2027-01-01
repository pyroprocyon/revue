package com.revue.identity.infrastructure;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import javax.crypto.KDF;
import javax.crypto.SecretKey;
import javax.crypto.spec.HKDFParameterSpec;

/** Makes one HMAC key for each use from a secret that is already set, so there is one secret to keep. */
public final class DerivedKey {
    public static final String ALGORITHM = "HmacSHA256";
    private static final int KEY_BYTES = 32;

    private DerivedKey() {
    }

    /** Another use has another key. A new secret changes every key. */
    public static SecretKey of(String secret, String use) {
        try {
            return KDF.getInstance("HKDF-SHA256")
                .deriveKey(
                    ALGORITHM,
                    HKDFParameterSpec.ofExtract()
                        .addIKM(secret.getBytes(StandardCharsets.UTF_8))
                        .thenExpand(use.getBytes(StandardCharsets.US_ASCII), KEY_BYTES));
        } catch (GeneralSecurityException failure) {
            throw new IllegalStateException("The key for " + use + " could not be derived", failure);
        }
    }
}
