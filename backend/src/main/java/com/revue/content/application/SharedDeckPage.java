package com.revue.content.application;

import java.time.LocalDate;
import java.util.List;
import java.util.Locale;
import org.jspecify.annotations.Nullable;

/** What the page of one deck link shows. {@code cards} is empty when the deck is too short for a trial. */
public record SharedDeckPage(
    String code,
    String title,
    String sharer,
    long cardCount,
    @Nullable NextTest nextTest,
    List<LinkedDeck.Card> cards) {

    public SharedDeckPage {
        cards = List.copyOf(cards);
    }

    /** The nearest test that covers the deck, and the days until it in Manila. */
    public record NextTest(LocalDate date, String type, long daysLeft) {
    }

    /** What a chat shows under the title. It leaves the test out, because Facebook keeps it for about 30 days. */
    public String previewText() {
        String made = String
            .format(Locale.ENGLISH, "%,d %s from %s.", cardCount, cardCount == 1 ? "card" : "cards", sharer);
        if (cards.isEmpty()) {
            return made;
        }
        return made + (cardCount == cards.size() ? " Try them all free" : " Try " + cards.size() + " free")
            + ", no account needed.";
    }
}
