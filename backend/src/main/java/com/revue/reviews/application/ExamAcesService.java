package com.revue.reviews.application;

import com.revue.reviews.application.ExamStore.DeckAces;
import com.revue.reviews.application.ExamStore.Exam;
import com.revue.reviews.application.ExamStore.StudyDone;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;

/** Shows a learner how many cards of one exam became Aces, by deck. */
@Service
public class ExamAcesService {
    private final LearnerAccess learners;
    private final ExamStore store;

    public ExamAcesService(LearnerAccess learners, ExamStore store) {
        this.learners = learners;
        this.store = store;
    }

    /** One deck or saved reviewer of an exam, by its topic ID. */
    public record AcesOfDeck(String id, long cards, long aces) {
    }

    /**
     * One exam's Aces. {@code dueBeforeExam} is true when Revue will ask one of them again before exam day. Study done
     * is present only without an Ace.
     */
    public record ExamAces(List<AcesOfDeck> decks, boolean dueBeforeExam, @Nullable StudyDone studyDone) {
    }

    public ExamAces aces(UUID id) {
        UUID learner = learners.current();
        List<DeckAces> decks = store.acesByDeck(learner, savedExam(learner, id));
        boolean hasAces = decks.stream().anyMatch(deck -> deck.aces() > 0);
        return new ExamAces(
            decks.stream().map(deck -> new AcesOfDeck(deck.id(), deck.cards(), deck.aces())).toList(),
            decks.stream().anyMatch(DeckAces::acesDueBeforeExam),
            hasAces ? null : studyDone(learner, id, decks));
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
