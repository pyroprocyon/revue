package com.revue.reviews.domain;

import java.nio.charset.StandardCharsets;

/** The name a learner gives a personal deck. */
public record DeckTitle(String value) {
    public static final int MAX_LENGTH = 50;
    /** Pasted into games and chats as a blank name, though Unicode counts both as visible. */
    private static final int HANGUL_FILLER = 0x3164;
    private static final int BLANK_BRAILLE = 0x2800;

    /** Rejects a title that shows nothing, such as one of zero-width characters, and one longer than the limit. */
    public DeckTitle {
        value = LearnerText.required(value, MAX_LENGTH);
        if (value.codePoints().allMatch(DeckTitle::isInvisible)) {
            throw new IllegalArgumentException("Title has no visible character");
        }
    }

    private static boolean isInvisible(int character) {
        return Character.isWhitespace(character)
            || Character.isSpaceChar(character)
            || Character.getType(character) == Character.FORMAT
            || character == HANGUL_FILLER
            || character == BLANK_BRAILLE;
    }

    /** Confirmation compares stored titles verbatim, including previously accepted titles. */
    public static String confirmationValue(String value) {
        LearnerText.required(value, Integer.MAX_VALUE);
        if (!StandardCharsets.UTF_8.newEncoder().canEncode(value)) {
            throw new IllegalArgumentException("Title contains an invalid character");
        }
        return value;
    }
}
