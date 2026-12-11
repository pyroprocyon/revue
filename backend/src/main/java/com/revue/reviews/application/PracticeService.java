package com.revue.reviews.application;

import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * Focus Practice reads. Practice is unscheduled, so these reads stay off the review queue, which can initialize
 * missing schedules, and write nothing.
 */
@Service
public class PracticeService {
    public static final int MAX_PRACTICE_CARDS = 5;
    private final LearnerAccess learners;
    private final PracticeStore practice;
    private final DeckStore decks;

    public PracticeService(LearnerAccess learners, PracticeStore practice, DeckStore decks) {
        this.learners = learners;
        this.practice = practice;
        this.decks = decks;
    }

    /** Up to five cards to suggest, in deck order. */
    public record Suggestions(List<PracticeStore.Suggestion> items) {
        public Suggestions {
            items = List.copyOf(items);
        }
    }

    public Suggestions suggestions(long deckId) {
        UUID learner = learners.current();
        List<PracticeStore.Suggestion> items = practice.suggestions(learner, deckId, MAX_PRACTICE_CARDS);
        if (items.isEmpty() && !decks.ownsDeck(learner, deckId)) {
            throw notFound();
        }
        return new Suggestions(items);
    }

    public DeckStore.Card card(long deckId, long cardId) {
        return practice.card(learners.current(), deckId, cardId).orElseThrow(PracticeService::notFound);
    }

    private static DeckProblem notFound() {
        return new DeckProblem(DeckProblem.Kind.NOT_FOUND);
    }
}
