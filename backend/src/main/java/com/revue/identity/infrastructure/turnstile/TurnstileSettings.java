package com.revue.identity.infrastructure.turnstile;

import java.net.URI;
import java.util.Objects;
import java.util.regex.Pattern;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** Whether Create account asks Cloudflare Turnstile about each visitor, and with which keys. */
@ConfigurationProperties("revue.signup-check")
record TurnstileSettings(Mode mode, String siteKey, String secretKey, URI verifyUrl, boolean allowTestSecrets) {
    /** Cloudflare documents these secrets for tests. The first accepts any text as a token. */
    private static final Pattern TEST_SECRET = Pattern.compile("\\dx0+AA");

    enum Mode {
        OFF,
        ON
    }

    TurnstileSettings {
        Objects.requireNonNull(mode, "revue.signup-check.mode must be off or on");
        siteKey = siteKey.strip();
        secretKey = secretKey.strip();
        if (mode == Mode.ON) {
            requireKey(siteKey, "revue.signup-check.site-key");
            requireKey(secretKey, "revue.signup-check.secret-key");
            if (!allowTestSecrets && TEST_SECRET.matcher(secretKey).matches()) {
                throw new IllegalArgumentException("revue.signup-check.secret-key is one of Cloudflare's test secrets");
            }
        }
    }

    private static void requireKey(String key, String name) {
        if (key.isEmpty()) {
            throw new IllegalArgumentException(name + " must be set while revue.signup-check.mode is on");
        }
    }

    @Override
    public String toString() {
        return "TurnstileSettings[redacted]";
    }
}
