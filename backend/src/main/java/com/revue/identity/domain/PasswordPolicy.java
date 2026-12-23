package com.revue.identity.domain;

import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Pattern;

/** Decides which passwords an account may get, and which ones are worth comparing with a stored hash. */
public final class PasswordPolicy {
    private static final int SHORTEST_NEW = 8;
    private static final int SHORTEST_EXISTING = 6;
    private static final int LONGEST = 64;
    private static final String PRODUCT_NAME = "revuetayo";
    private static final Set<String> COMMON = CommonPasswords.read();
    private static final Pattern DIGIT_SEPARATORS = Pattern.compile("[ /-]");
    private static final Pattern REPEATED_SHORT_PIECE = Pattern.compile("(.{1,7})\\1+", Pattern.DOTALL);

    private PasswordPolicy() {
    }

    /** Checks a password that an account is about to get, at signup, a change or a reset. */
    public static void validateNew(Username username, String password) {
        validateNew(password);
        if (password.toLowerCase(Locale.ROOT).equals(username.value())) {
            throw tooCommon();
        }
    }

    /** Checks everything but the username, for a learner who hasn't proved yet which account is theirs. */
    public static void validateNew(String password) {
        if (!hasLength(password, SHORTEST_NEW)) {
            throw new IllegalArgumentException("Use a password of 8–64 characters");
        }
        if (isOnlyDigits(password)) {
            throw new IllegalArgumentException("Numbers alone are easy to guess. Add a word.");
        }
        if (isGuessedEarly(password.toLowerCase(Locale.ROOT))) {
            throw tooCommon();
        }
    }

    /** Checks a password that a learner is proving. Accounts from the pilot can still have one of 6 or 7 characters. */
    public static void validateExisting(String password) {
        if (!hasLength(password, SHORTEST_EXISTING)) {
            throw new IllegalArgumentException("Use a password of 6–64 characters");
        }
    }

    private static IllegalArgumentException tooCommon() {
        return new IllegalArgumentException("That password is too common. Add a word or two.");
    }

    private static boolean hasLength(String password, int shortest) {
        Objects.requireNonNull(password, "Password is required");
        int characters = password.codePointCount(0, password.length());
        boolean validUnicode = password.codePoints().noneMatch(point -> point >= 0xD800 && point <= 0xDFFF);
        return characters >= shortest && characters <= LONGEST && validUnicode;
    }

    private static boolean isOnlyDigits(String password) {
        String withoutSeparators = DIGIT_SEPARATORS.matcher(password).replaceAll("");
        return !withoutSeparators.isEmpty() && withoutSeparators.codePoints().allMatch(Character::isDigit);
    }

    private static boolean isGuessedEarly(String lowerCased) {
        return COMMON.contains(lowerCased)
            || lowerCased.equals(PRODUCT_NAME)
            || REPEATED_SHORT_PIECE.matcher(lowerCased).matches();
    }
}
