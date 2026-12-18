package com.revue.reviews.application;

import com.revue.reviews.domain.ExamType;
import com.revue.reviews.domain.NewCardPace;
import java.time.LocalDate;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.SortedMap;
import java.util.TreeMap;
import java.util.UUID;

/** A learner's own exam dates. Nothing here reads or writes another learner's rows, or changes a schedule. */
public interface ExamStore {
    /** An exam and the topic IDs of the decks and saved reviewers it covers, such as {@code deck-4}. */
    record Exam(UUID id, String name, LocalDate date, ExamType type, List<String> covers) {
        public Exam {
            covers = List.copyOf(covers);
        }
    }

    /** One deck or saved reviewer an exam can cover. */
    record Choice(String id, String title, boolean savedReviewer, boolean paused, boolean hasCards) {
    }

    /**
     * Covered cards that were never reviewed and aren't paused, counted on the earliest exam day that covers each, with
     * the allowance they share with the Library.
     */
    record WaitingCards(SortedMap<LocalDate, Long> byDay, NewCardPace pace) {
        public WaitingCards {
            byDay = Collections.unmodifiableSortedMap(new TreeMap<>(byDay));
        }
    }

    /** Covered cards with at least one scheduled review, and the Manila days that had one. */
    record StudyDone(long cards, long days) {
    }

    /**
     * Every saved exam, earliest first, and exams before quizzes on the same day.
     * Decks in Recently deleted and reviewers removed from the Library are left out of {@code covers}.
     */
    List<Exam> exams(UUID learner);

    /** The learner's decks, then their saved reviewers. */
    List<Choice> choices(UUID learner);

    /**
     * Creates or replaces the learner's exam with this ID. A covered deck in Recently deleted stays covered, so
     * restoring it brings it back, and so does a covered reviewer removed from the Library when it is saved again.
     *
     * @throws ExamProblem with {@code DECK_UNAVAILABLE} when a covered deck or reviewer isn't in the learner's Library
     */
    void save(UUID learner, Exam exam, Optional<Exam> previous);

    void remove(UUID learner, UUID examId);

    /** Counts each card once, on the earliest exam day from {@code firstDay} through {@code lastDay} that covers it. */
    WaitingCards waitingCards(UUID learner, LocalDate firstDay, LocalDate lastDay, LocalDate today);

    /** Counts a card once, even when several exams that day cover it. */
    StudyDone studyDone(UUID learner, LocalDate examDay);
}
