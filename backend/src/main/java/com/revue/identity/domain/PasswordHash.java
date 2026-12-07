package com.revue.identity.domain;

import java.util.Objects;
import java.util.regex.Pattern;

/** Already encoded by the password adapter, including its algorithm/version prefix. No raw password. */
public record PasswordHash(String value) {
    private static final Pattern ENCODED = Pattern.compile("\\{[A-Za-z0-9@._-]+}[^\\s]+");

    public PasswordHash {
        Objects.requireNonNull(value, "Password hash is required");
        if (value.length() > 1024 || !ENCODED.matcher(value).matches()) {
            throw new IllegalArgumentException("An encoded password with an algorithm prefix is required");
        }
    }

    @Override
    public String toString() {
        return "PasswordHash[redacted]";
    }
}
