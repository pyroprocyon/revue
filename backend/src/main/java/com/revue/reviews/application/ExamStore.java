package com.revue.reviews.application;

import com.revue.reviews.domain.ExamType;
import com.revue.reviews.domain.MemoryModel;
import com.revue.reviews.domain.NewCardPace;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Collections;
import java.util.EnumSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.SortedMap;
import java.util.TreeMap;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** A learner's own exam dates. Nothing here reads or writes another learner's rows, or changes a schedule. */
public interface ExamStore {
    /** An exam and the topic IDs of the decks and saved reviewers it covers, such as {@code deck-4}. */
    record Exam(UUID id, String name, LocalDate date, ExamType type, List<String> covers) {
        public Exam {
            covers = List.copyOf(covers);
        }

        /**
         * What differs from the saved exam. Decks compare without their order, because the browser sends them as the
         * learner tapped them and the database returns them by ID.
         */
        public Set<ExamField> changesFrom(Exam saved) {
            var changes = EnumSet.noneOf(ExamField.class);
            if (!saved.name().equals(name)) {
                changes.add(ExamField.NAME);
            }
            if (!saved.date().equals(date)) {
                changes.add(ExamField.DATE);
            }
            if (saved.type() != type) {
                changes.add(ExamField.TYPE);
            }
            if (!Set.copyOf(saved.covers()).equals(Set.copyOf(covers))) {
                changes.add(ExamField.DECKS);
            }
            return changes;
        }
    }

    /** A part of an exam that a save can change. */
    enum ExamField {
        NAME,
        DATE,
        TYPE,
        DECKS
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

    /**
     * One card an exam covers. {@code memory} is null for a card never reviewed, or last reviewed under another
     * scheduler profile.
     */
    record CoveredCard(boolean paused, boolean reviewed, MemoryModel.@Nullable Memory memory) {
    }

    /**
     * What was true when an exam was set or changed. It can't be worked out later, because decks and cards change.
     * {@code unstartedCards} leaves out paused decks and reviewers, and the other counts include them.
     * {@code predictedRecall} is the average over the reviewed cards, and null without any.
     */
    record Forecast(
        Instant recordedAt,
        LocalDate examDate,
        long daysLeft,
        List<String> covers,
        long coveredCards,
        long unstartedCards,
        long reviewedCards,
        @Nullable Double predictedRecall,
        String schedulerId) {
        public Forecast {
            covers = List.copyOf(covers);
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

    /** The saved exam's active cards, each once, leaving out decks and reviewers no longer in the Library. */
    List<CoveredCard> coveredCards(UUID learner, UUID examId, String schedulerId);

    /** Keeps at most {@code limit} forecasts per exam. At the limit, the new one replaces the newest. */
    void addForecast(UUID learner, UUID examId, Forecast forecast, int limit);

    void remove(UUID learner, UUID examId);

    /** Counts each card once, on the earliest exam day from {@code firstDay} through {@code lastDay} that covers it. */
    WaitingCards waitingCards(UUID learner, LocalDate firstDay, LocalDate lastDay, LocalDate today);

    /** Counts a card once, even when several exams that day cover it. */
    StudyDone studyDone(UUID learner, LocalDate examDay);
}
