package com.revue.identity.domain;

import java.util.Locale;
import java.util.Objects;
import java.util.regex.Pattern;

/** The pilot uses one lowercase ASCII key for lookup, uniqueness and admission. */
public record Username(String value) {
    private static final Pattern CANONICAL = Pattern.compile("[a-z0-9_-]{3,32}");

    /** Canonicalizes and validates the pilot's ASCII username. */
    public Username {
        Objects.requireNonNull(value, "Username is required");
        if (value.length() > 128 || !value.chars().allMatch(character -> character < 128)) {
            throw new IllegalArgumentException("Use 3–32 letters, numbers, underscores or hyphens for your username");
        }
        value = value.strip().toLowerCase(Locale.ROOT);
        if (!CANONICAL.matcher(value).matches()) {
            throw new IllegalArgumentException("Use 3–32 letters, numbers, underscores or hyphens for your username");
        }
    }

    @Override
    public String toString() {
        return "Username[redacted]";
    }
}
