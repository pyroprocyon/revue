package com.revue.reviews.application;

import com.revue.reviews.application.ExamStore.DeckAces;
import com.revue.reviews.application.ExamStore.Exam;
import com.revue.reviews.application.ExamStore.StudyDone;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;

/**
 * Shows a learner how many cards of one exam became Keepers and Aces through exam day, by deck. Every Ace is also a
 * Keeper.
 */
@Service
public class ExamAcesService {
    /** A card becomes a Keeper the first time its next review is set at least this many days ahead. */
    public static final int KEEPER_MIN_INTERVAL_DAYS = 7;
    private final LearnerAccess learners;
    private final ExamStore store;

    public ExamAcesService(LearnerAccess learners, ExamStore store) {
        this.learners = learners;
        this.store = store;
    }

    /** One deck or saved reviewer of an exam, by its topic ID. */
    public record AcesOfDeck(String id, long cards, long keepers, long aces) {
    }

    /**
     * One exam's Keepers and Aces. {@code dueBeforeExam} is true when Revue will ask a Keeper again before exam day.
     * Study done is present only without a Keeper.
     */
    public record ExamAces(List<AcesOfDeck> decks, boolean dueBeforeExam, @Nullable StudyDone studyDone) {
    }

    public ExamAces aces(UUID id) {
        UUID learner = learners.current();
        List<DeckAces> decks = store.acesByDeck(learner, savedExam(learner, id));
        boolean hasKeepers = decks.stream().anyMatch(deck -> deck.keepers() > 0);
        return new ExamAces(
            decks.stream().map(deck -> new AcesOfDeck(deck.id(), deck.cards(), deck.keepers(), deck.aces())).toList(),
            decks.stream().anyMatch(DeckAces::keepersDueBeforeExam),
            hasKeepers ? null : studyDone(learner, id, decks));
    }

    private Exam savedExam(UUID learner, UUID id) {
        return store.exams(learner)
            .stream()
            .map(ExamStore.SavedExam::exam)
            .filter(exam -> exam.id().equals(id))
            .findFirst()
            .orElseThrow(() -> new ExamProblem(ExamProblem.Kind.EXAM_CHANGED));
    }

    private StudyDone studyDone(UUID learner, UUID id, List<DeckAces> decks) {
        long cards = decks.stream().mapToLong(DeckAces::reviewedCards).sum();
        return new StudyDone(cards, store.studyDays(learner, List.of(id)).getOrDefault(id, 0L));
    }
}
