package com.revue.identity.application;

import java.util.Optional;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;

/** The versions of the consent line and the privacy notice that the signup page showed. Each version is a date. */
public record SignupConsent(String lineVersion, String noticeVersion) {
    private static final Pattern VERSION = Pattern.compile("\\d{4}-\\d{2}-\\d{2}");

    public SignupConsent {
        if (!VERSION.matcher(lineVersion).matches() || !VERSION.matcher(noticeVersion).matches()) {
            throw new IllegalArgumentException("Reload the page and try again");
        }
    }

    /** Empty when the page sent no versions, because it was opened before the consent line existed. */
    public static Optional<SignupConsent> shown(@Nullable String lineVersion, @Nullable String noticeVersion) {
        if (lineVersion == null && noticeVersion == null) {
            return Optional.empty();
        }
        if (lineVersion == null || noticeVersion == null) {
            throw new IllegalArgumentException("Reload the page and try again");
        }
        return Optional.of(new SignupConsent(lineVersion, noticeVersion));
    }
}
