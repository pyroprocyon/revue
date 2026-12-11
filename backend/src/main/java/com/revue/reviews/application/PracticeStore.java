package com.revue.reviews.application;

import com.revue.reviews.domain.ReviewRating;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** Focus Practice reads for one owner's personal deck. They never write schedules, ratings or review logs. */
public interface PracticeStore {
    /** A card whose latest rating, given to its current text, was Missed or Hard. */
    record Suggestion(DeckStore.Card card, ReviewRating rating) {
    }

    /**
     * Picks the cards with the newest Missed or Hard ratings, up to the limit, and returns them in deck order. Empty
     * when the owner has no such deck or no card qualifies.
     */
    List<Suggestion> suggestions(UUID owner, long deckId, int limit);

    /** One active card of the owner's deck. Empty when the deck or card is missing, removed or someone else's. */
    Optional<DeckStore.Card> card(UUID owner, long deckId, long cardId);
}
