package com.revue.reviews.application;

import com.revue.reviews.domain.ExamFeel;
import com.revue.reviews.domain.ExamScore;
import com.revue.reviews.domain.ExamType;
import com.revue.reviews.domain.MemoryModel;
import com.revue.reviews.domain.NewCardPace;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Collections;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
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

        public boolean changesForecastOf(Exam saved) {
            Set<ExamField> changes = changesFrom(saved);
            return changes.contains(ExamField.DATE) || changes.contains(ExamField.DECKS);
        }
    }

    /** A part of an exam that a save can change. */
    enum ExamField {
        NAME,
        DATE,
        TYPE,
        DECKS
    }

    /** How a past exam went, as the learner answered, and when the answer last changed. */
    record ExamResult(ExamFeel feel, @Nullable ExamScore score, Instant changedAt) {
    }

    /**
     * {@code askAfter} is the first day Today may ask about the exam again, and null when nothing was put off.
     * {@code pauseAnswered} is true once the learner chose which of its decks to pause, or kept them all.
     */
    record SavedExam(Exam exam, @Nullable ExamResult result, @Nullable LocalDate askAfter, boolean pauseAnswered) {
        /** Once the exam has passed its decks are settled, and once it has a result its date is too. */
        public boolean changesWhatIsOver(Exam changed) {
            Set<ExamField> changes = changed.changesFrom(exam);
            return changes.contains(ExamField.DECKS) || result != null && changes.contains(ExamField.DATE);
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
     * The active cards of one deck or saved reviewer an exam covers. {@code keepersDueBeforeExam} is false for a
     * paused deck, because Revue doesn't ask its cards.
     */
    record DeckAces(String id, long cards, long reviewedCards, long keepers, long aces, boolean keepersDueBeforeExam) {
    }

    /**
     * Every saved exam, earliest first, and exams before quizzes on the same day.
     * Decks in Recently deleted and reviewers removed from the Library are left out of {@code covers}.
     */
    List<SavedExam> exams(UUID learner);

    /** The learner's decks, then their saved reviewers. */
    List<Choice> choices(UUID learner);

    /**
     * Creates or replaces the learner's exam with this ID. A covered deck in Recently deleted stays covered, so
     * restoring it brings it back, and so does a covered reviewer removed from the Library when it is saved again.
     * A new date removes the pause answer and what Today put off, because they belonged to the old one.
     * {@code dateFromLink} marks a new exam whose date came from a classmate's deck link, until its date changes.
     *
     * @throws ExamProblem with {@code DECK_UNAVAILABLE} when a covered deck or reviewer isn't in the learner's Library
     */
    void save(UUID learner, Exam exam, Optional<SavedExam> previous, boolean dateFromLink);

    /** Replaces the result, and copies the privacy notice version the learner has accepted. */
    void saveResult(UUID learner, SavedExam previous, ExamResult result);

    /** Removes the result and keeps Today from asking again before {@code askAfter}. */
    void removeResult(UUID learner, UUID examId, LocalDate askAfter);

    void askAfter(UUID learner, SavedExam previous, LocalDate day);

    /** Keeps Today from asking again which of the exam's decks to pause. */
    void savePauseAnswer(UUID learner, SavedExam previous);

    /** Manila days through exam day with a scheduled review of the exam's own cards, for each of these exams. */
    Map<UUID, Long> studyDays(UUID learner, List<UUID> examIds);

    /** The exam's decks and reviewers, counting active cards added, and Keepers and Aces reached, through exam day. */
    List<DeckAces> acesByDeck(UUID learner, Exam exam);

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
