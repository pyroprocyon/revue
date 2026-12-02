package com.revue.reviews.domain;

import java.nio.charset.StandardCharsets;

/** The name a learner gives a personal deck. */
public record DeckTitle(String value) {
    public static final int MAX_LENGTH = 50;

    /** Rejects a blank title and one longer than the limit. */
    public DeckTitle {
        value = LearnerText.required(value, MAX_LENGTH);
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
