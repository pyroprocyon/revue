package com.revue.reviews.application;

import com.revue.reviews.domain.AttemptMode;
import com.revue.reviews.domain.ReviewRating;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Persistence port for bounded queues and immutable rating results. */
public interface ReviewStore {
    int DEFAULT_DAILY_NEW_CARD_LIMIT = 10;
    int MAX_DAILY_NEW_CARD_LIMIT = 20;
    /** Exam-first order serves an exam's cards first from this many days before it through its day. */
    int EXAM_FIRST_DAYS = 14;

    int dailyNewCardLimit(UUID learner);

    void saveDailyNewCardLimit(UUID learner, int previousLimit, int limit);

    /**
     * Exact original inputs, used for idempotent replay. {@link AnswerTimes} stay out of it: the previous server can
     * save a rating without its times, and the retry that brings them must still match.
     */
    record Rating(
        ReviewRating rating,
        AttemptMode attemptMode,
        UUID requestId,
        long expectedVersion,
        int contentVersion) {
        /** Throws {@link ReviewProblem} for a rating or attempt mode outside the supported values. */
        public static Rating parse(
            @Nullable String rating,
            @Nullable String attemptMode,
            UUID requestId,
            long expectedVersion,
            int contentVersion) {
            return new Rating(
                supported(ReviewRating.class, rating),
                supported(AttemptMode.class, attemptMode),
                requestId,
                expectedVersion,
                contentVersion);
        }

        private static <E extends Enum<E>> E supported(Class<E> type, @Nullable String name) {
            if (name == null) {
                throw new ReviewProblem(ReviewProblem.Kind.INVALID_RATING);
            }
            try {
                return Enum.valueOf(type, name);
            } catch (IllegalArgumentException _) {
                throw new ReviewProblem(ReviewProblem.Kind.INVALID_RATING);
            }
        }
    }

    /** Response reconstructed exclusively from the committed log. */
    record Result(
        String cardId,
        UUID requestId,
        Instant reviewedAt,
        LocalDate recommendedReviewDate,
        LocalDate nextReviewDate,
        long scheduleVersion) {
    }

    /** Original input and immutable result of a rating. */
    record Logged(Rating input, Result result) {
    }

    /** Current state of a card the learner may study: one in a saved set or in the learner's own deck. */
    record Schedule(String schedulerId, String state, long version, @Nullable LocalDate due) {
    }

    /**
     * Bounded study projection, including the displayed text version. {@code setTitle} is the title of the saved set
     * or personal deck. A personal card has no publisher.
     *
     * <p>{@code keyIdeas} is always empty, because cards no longer have key ideas. The previous frontend reads the list
     * without checking for it, so it stays until no open tab can run that frontend; remove it in the next release.
     */
    record Card(
        String id,
        String question,
        String answer,
        @Nullable String explanation,
        @Nullable String memoryHook,
        @Nullable String source,
        List<String> keyIdeas,
        String setTitle,
        @Nullable String publisherName,
        int contentVersion,
        long version) {
    }

    /**
     * One owned deck or saved set with at least one scheduled card due. {@code examName} is the exam that puts its due
     * cards first, when one is in its exam-first window.
     */
    record Topic(String id, String title, long dueCards, @Nullable String examName) {
    }

    /** One exam's deck or saved set with no card due and new cards that fit what is left of today's allowance. */
    record NewTopic(String id, String title, long newCards, String examName) {
    }

    /** One Manila calendar day with or without a saved review. */
    record StudyDay(LocalDate date, boolean studied) {
    }

    /** Remaining work in a paused topic, including fresh cards deferred by the daily limit. */
    record Continuation(@Nullable String topicTitle, long dueCards, long newCards, long unintroducedCards) {
    }

    /**
     * What today's reviews changed: the topic's active cards, its Keepers and Aces, and the learner's Aces in all
     * topics. A count before today leaves out the cards that became one on {@code today}. {@code allAces} includes
     * deleted cards, so it never goes down.
     */
    record TodayProgress(
        LocalDate today,
        long cards,
        long keepers,
        long keepersBeforeToday,
        long aces,
        long acesBeforeToday,
        long allAces,
        long allAcesBeforeToday) {
    }

    /**
     * One calculation supplies both Today and the next batch. {@code daysStudied} counts every Manila day the learner
     * ever reviewed on, in any topic. Only a topic's summary has it and {@code progress}, for the finish of a review.
     * {@code studyDay} is the number of the day card for today: the days studied before today, plus one. Only Today's
     * summary has it.
     */
    record Queue(
        long totalCards,
        long availableCards,
        long dueCards,
        long newCards,
        @Nullable LocalDate nextReviewDate,
        List<Card> cards,
        List<Topic> topics,
        List<NewTopic> newTopics,
        List<StudyDay> studyDays,
        @Nullable String topicTitle,
        long unintroducedCards,
        @Nullable Continuation continuation,
        @Nullable Long recoveryRefreshAfterMs,
        @Nullable Long daysStudied,
        @Nullable Long studyDay,
        @Nullable TodayProgress progress) {
    }

    /** The projected queue and whether it includes new cards that still need stored schedules. */
    record QueueRead(Queue queue, boolean missingSchedules) {
    }

    /** Replay and scheduling facts from the same snapshot under the learner lock. */
    sealed interface RatingState {
        /** A committed rating takes precedence over current card availability. */
        record Replay(Logged previous) implements RatingState {
            public Replay {
                Objects.requireNonNull(previous);
            }
        }

        /** The card text is share-locked until the rating transaction finishes. */
        record Available(Schedule schedule, int newCardsLeft, @Nullable Card changedCard) implements RatingState {
            public Available {
                Objects.requireNonNull(schedule);
            }
        }

        /** No schedule is available to the learner for the requested card. */
        record Unavailable() implements RatingState {
        }
    }

    /** Adds only missing initial schedules for cards in saved sets and in the learner's own decks. */
    void initialize(UUID learner, String profile, String initialState, @Nullable String topic);

    /** Counts and reads one bounded batch from the same database snapshot. */
    QueueRead queue(
        UUID learner,
        LocalDate today,
        int limit,
        @Nullable String topic,
        boolean includeNew,
        @Nullable String pausedTopic);

    /** Reads an original request without requiring current content access. */
    Optional<Logged> logged(UUID learner, UUID requestId);

    RatingState ratingState(UUID learner, long cardId, Rating input, LocalDate today);

    /**
     * Saves the rating and advances the schedule in the caller's transaction. Returns false on duplicate requests.
     *
     * @throws ReviewProblem with {@code STALE_SCHEDULE} if the schedule cannot advance. The caller's transaction rolls
     *         back the new log.
     */
    boolean saveRating(
        UUID learner,
        Rating input,
        AnswerTimes times,
        Result result,
        LocalDate day,
        String profile,
        String state);

    /** Emits a new saved event only after the enclosing transaction commits. */
    void saved(UUID learner, Rating input, Result result);
}
