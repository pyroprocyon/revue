package com.revue.identity.application;

import java.security.SecureRandom;

final class CodeDigits {
    private static final int CODES_OF_EIGHT_DIGITS = 100_000_000;
    private static final SecureRandom RANDOM = new SecureRandom();

    private CodeDigits() {
    }

    static String random() {
        return "%08d".formatted(RANDOM.nextInt(CODES_OF_EIGHT_DIGITS));
    }
}
