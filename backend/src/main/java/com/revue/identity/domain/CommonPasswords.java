package com.revue.identity.domain;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * The shipped list holds each entry of SecLists' {@code 100k-most-used-passwords-NCSC.txt} with 8 or more characters,
 * in lower case.
 */
final class CommonPasswords {
    private static final String RESOURCE = "/passwords/common-passwords.txt";

    private CommonPasswords() {
    }

    /** Some entries start with {@code #}, so every line counts. */
    static Set<String> read() {
        var resource = Objects.requireNonNull(CommonPasswords.class.getResourceAsStream(RESOURCE), RESOURCE);
        try (var lines = new BufferedReader(new InputStreamReader(resource, StandardCharsets.UTF_8))) {
            return lines.lines().collect(Collectors.toUnmodifiableSet());
        } catch (IOException unreadable) {
            throw new UncheckedIOException(unreadable);
        }
    }
}
