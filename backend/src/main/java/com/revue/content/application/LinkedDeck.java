package com.revue.content.application;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;

/**
 * A student's deck whose link is on, as anyone with the link sees it. A card's own source text stays with its owner.
 * {@code upcomingTests} is empty when the owner hides the date, and starts with the nearest one.
 */
public record LinkedDeck(
    String code,
    UUID owner,
    String title,
    String sharer,
    long cardCount,
    List<Card> firstCards,
    List<Test> upcomingTests) {

    // A published reviewer's code is its set ID in base 36, which won't reach eight characters.
    private static final Pattern CODE_SHAPE = Pattern.compile("[a-z0-9]{8}");

    public LinkedDeck {
        firstCards = List.copyOf(firstCards);
        upcomingTests = List.copyOf(upcomingTests);
    }

    /** The question on the front, and the answer with its optional note and memory tip on the back. */
    public record Card(
        String key,
        String question,
        String answer,
        @Nullable String explanation,
        @Nullable String memoryHook) {
    }

    /** A test that covers the deck, without the name its owner typed. */
    public record Test(LocalDate date, String type) {
    }

    public static boolean isCode(String code) {
        return CODE_SHAPE.matcher(code).matches();
    }

    public Optional<Test> nextTest(LocalDate today) {
        return upcomingTests.stream().filter(test -> !test.date().isBefore(today)).findFirst();
    }
}
