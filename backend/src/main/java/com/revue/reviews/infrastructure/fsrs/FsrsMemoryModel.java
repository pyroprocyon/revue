package com.revue.reviews.infrastructure.fsrs;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.revue.reviews.domain.MemoryModel;
import com.revue.reviews.domain.ReviewRating;
import io.github.openspacedrepetition.Card;
import io.github.openspacedrepetition.Rating;
import io.github.openspacedrepetition.Scheduler;
import java.time.Duration;
import java.time.Instant;

/** FSRS-6 implementation of the existing daily-v1 profile. */
public final class FsrsMemoryModel implements MemoryModel {
    /** The saved state's JSON names for the values that predict recall. An FSRS library update could rename them. */
    public static final String STABILITY_FIELD = "stability";
    public static final String LAST_REVIEW_FIELD = "lastReview";
    // Stored states use the FSRS library's Jackson 2 defaults and ISO timestamps.
    private static final JsonMapper STATE_JSON = JsonMapper.builder()
        .addModule(new JavaTimeModule())
        .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS)
        .build();
    private final Scheduler scheduler;

    public FsrsMemoryModel(boolean fuzzIntervals) {
        scheduler = Scheduler.builder()
            .desiredRetention(0.9)
            .learningSteps(new Duration[0])
            .relearningSteps(new Duration[0])
            .maximumInterval(36500)
            .enableFuzzing(fuzzIntervals)
            .build();
    }

    @Override
    public String initialState() {
        return writeState(Card.builder().cardId(0).build());
    }

    @Override
    public Prediction firstReview(int cardId, ReviewRating rating, Instant modelTime) {
        return review(Card.builder().cardId(cardId).build(), rating, modelTime);
    }

    @Override
    public Prediction nextReview(String stateJson, ReviewRating rating, Instant modelTime) {
        return review(readState(stateJson), rating, modelTime);
    }

    @Override
    public double recall(Memory memory, Instant modelTime) {
        // Without a card ID, the library sleeps 1 ms per card to create a unique one.
        var card = Card.builder().cardId(0).stability(memory.stability()).lastReview(memory.lastReview()).build();
        return scheduler.getCardRetrievability(card, modelTime);
    }

    private Prediction review(Card card, ReviewRating rating, Instant modelTime) {
        Rating modelRating = switch (rating) {
            case AGAIN -> Rating.AGAIN;
            case HARD -> Rating.HARD;
            case GOOD -> Rating.GOOD;
            case EASY -> Rating.EASY;
        };
        Card updated = scheduler.reviewCard(card, modelRating, modelTime).card();
        return new Prediction(writeState(updated), updated.getDue());
    }

    private static Card readState(String stateJson) {
        try {
            return STATE_JSON.readValue(stateJson, Card.class);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Cannot read saved FSRS state", ex);
        }
    }

    private static String writeState(Card state) {
        try {
            return STATE_JSON.writeValueAsString(state);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Cannot write FSRS state", ex);
        }
    }
}
