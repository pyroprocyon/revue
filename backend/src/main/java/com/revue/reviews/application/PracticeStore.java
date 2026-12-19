package com.revue.reviews.application;

import com.revue.reviews.domain.PracticeOutcome;
import com.revue.reviews.domain.ReviewRating;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Focus Practice in one owner's personal deck. Its log never changes schedules, ratings or review logs. */
public interface PracticeStore {
    /** A card whose latest rating, given to its current text, was Missed or Hard. */
    record Suggestion(DeckStore.Card card, ReviewRating rating) {
    }

    /**
     * Picks the cards with the newest Missed or Hard ratings, up to the limit, and returns them in deck order. Empty
     * when the owner has no such deck or no card qualifies.
     */
    List<Suggestion> suggestions(UUID owner, long deckId, int limit);

    /** One card revealed or skipped. A skip has no time and no typed answer. */
    record LogEntry(
        Instant practicedAt,
        int contentVersion,
        PracticeOutcome outcome,
        @Nullable Integer revealMs,
        @Nullable Boolean answerTyped) {
    }

    /** Counts the owner's log entries from {@code start} until {@code end}. */
    long loggedBetween(UUID owner, Instant start, Instant end);

    /** Returns false without logging when the deck or card is missing, removed or someone else's. */
    boolean log(UUID owner, long deckId, long cardId, LogEntry entry);

    /** One active card of the owner's deck. Empty when the deck or card is missing, removed or someone else's. */
    Optional<DeckStore.Card> card(UUID owner, long deckId, long cardId);
}
