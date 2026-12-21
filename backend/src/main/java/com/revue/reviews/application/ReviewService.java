package com.revue.reviews.application;

import com.revue.reviews.application.ReviewStore.RatingState;
import com.revue.reviews.domain.AttemptMode;
import com.revue.reviews.domain.DailyReviewScheduler;
import com.revue.reviews.domain.ReviewRating;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Daily reviews serialized per learner, with one atomic result and same-request replay. */
@Service
public class ReviewService {
    private static final Pattern TOPIC_ID = Pattern.compile("(?:deck|set)-[1-9]\\d{0,18}");
    private final LearnerAccess learners;
    private final ReviewStore store;
    private final StudyDates studyDates;
    private final DailyReviewScheduler scheduler;
    private final ScheduleRepair scheduleRepair;
    private final Clock clock;

    public ReviewService(
        LearnerAccess learners,
        ReviewStore store,
        StudyDates studyDates,
        DailyReviewScheduler scheduler,
        ScheduleRepair scheduleRepair,
        Clock clock) {
        this.learners = learners;
        this.store = store;
        this.studyDates = studyDates;
        this.scheduler = scheduler;
        this.scheduleRepair = scheduleRepair;
        this.clock = clock;
    }

    /**
     * Applies the same rules to a learner who isn't signed in through a web request. Spring doesn't wrap the returned
     * service, so the caller must open the transaction.
     */
    public ReviewService withLearner(LearnerAccess learner) {
        return new ReviewService(learner, store, studyDates, scheduler, scheduleRepair, clock);
    }

    @Transactional(readOnly = true)
    public int dailyNewCardLimit() {
        return store.dailyNewCardLimit(learners.current());
    }

    @Transactional
    public int setDailyNewCardLimit(int limit) {
        if (limit != ReviewStore.DEFAULT_DAILY_NEW_CARD_LIMIT && limit != ReviewStore.MAX_DAILY_NEW_CARD_LIMIT) {
            throw new ReviewProblem(ReviewProblem.Kind.INVALID_NEW_CARD_LIMIT);
        }
        UUID learner = learners.lockCurrent();
        int previousLimit = store.dailyNewCardLimit(learner);
        if (limit != previousLimit) {
            store.saveDailyNewCardLimit(learner, previousLimit, limit);
        }
        return limit;
    }

    /** Builds Today and at most five cards without consuming the daily allowance. */
    public ReviewStore.Queue queue(
        int limit,
        @Nullable String topic,
        boolean includeNew,
        boolean summaryOnly,
        @Nullable String pausedTopic) {
        if (limit < 1 || limit > 5) {
            throw new ReviewProblem(ReviewProblem.Kind.INVALID_LIMIT);
        }
        if ((topic != null && !TOPIC_ID.matcher(topic).matches())
            || (pausedTopic != null && (!summaryOnly || topic != null || !TOPIC_ID.matcher(pausedTopic).matches()))) {
            throw new ReviewProblem(ReviewProblem.Kind.INVALID_TOPIC);
        }
        UUID learner = learners.current();
        var today = DailyReviewScheduler.studyDate(clock.instant());
        var result = store
            .queue(learner, today, summaryOnly ? 0 : limit, topic, topic == null || includeNew, pausedTopic);
        if (result.missingSchedules()) {
            scheduleRepair.initializeMissing(topic);
        }
        return result.queue();
    }

    /** Saves one rating, or returns its original result without advancing again. A retry keeps the first times. */
    @Transactional
    public ReviewStore.Result rate(long cardId, ReviewStore.Rating input, AnswerTimes times) {
        validate(cardId, input);
        UUID learner = learners.lockCurrent();
        // PostgreSQL stores microseconds; normalize before building the first and replayed bodies.
        var reviewedAt = clock.instant().truncatedTo(ChronoUnit.MICROS);
        var today = DailyReviewScheduler.studyDate(reviewedAt);
        return switch (store.ratingState(learner, cardId, input, today)) {
            case RatingState.Replay(var previous) -> replay(cardId, input, previous);
            case RatingState.Available facts -> saveNewRating(learner, cardId, input, times, reviewedAt, today, facts);
            case RatingState.Unavailable() -> throw new ReviewProblem(ReviewProblem.Kind.UNAVAILABLE);
        };
    }

    private ReviewStore.Result saveNewRating(
        UUID learner,
        long cardId,
        ReviewStore.Rating input,
        AnswerTimes times,
        Instant reviewedAt,
        LocalDate today,
        RatingState.Available facts) {
        var state = facts.schedule();
        if (state.version() != input.expectedVersion()) {
            throw new ReviewProblem(ReviewProblem.Kind.STALE_SCHEDULE);
        }
        if (state.due() != null && state.due().isAfter(today)) {
            throw new ReviewProblem(ReviewProblem.Kind.NOT_DUE);
        }
        if (state.version() == 0 && facts.newCardsLeft() == 0) {
            throw new ReviewProblem(ReviewProblem.Kind.DAILY_LIMIT);
        }
        if (!DailyReviewScheduler.PROFILE.equals(state.schedulerId())) {
            throw new ReviewProblem(ReviewProblem.Kind.UNSUPPORTED_SCHEDULER);
        }
        if (facts.changedCard() != null) {
            throw ReviewProblem.contentChanged(facts.changedCard());
        }
        var prediction = scheduler
            .nextReview(state.state(), input.rating(), reviewedAt, DailyReviewScheduler.STUDENT_ZONE);
        var result = new ReviewStore.Result(
            Long.toString(cardId),
            input.requestId(),
            reviewedAt,
            prediction.reviewDate(),
            prediction.reviewDate(),
            state.version() + 1);
        if (!store.saveRating(learner, input, times, result, today, state.schedulerId(), prediction.stateJson())) {
            return replay(cardId, input, store.logged(learner, input.requestId()).orElseThrow());
        }
        studyDates.recordStudyDay(learner, today);
        store.saved(learner, input, result);
        return result;
    }

    private static ReviewStore.Result replay(long cardId, ReviewStore.Rating input, ReviewStore.Logged previous) {
        if (!previous.input().equals(input) || !previous.result().cardId().equals(Long.toString(cardId))) {
            throw new ReviewProblem(ReviewProblem.Kind.REQUEST_REUSED);
        }
        return previous.result();
    }

    private static void validate(long cardId, ReviewStore.Rating input) {
        if (cardId < 1
            || input.requestId() == null
            || input.expectedVersion() < 0
            || input.expectedVersion() == Long.MAX_VALUE
            || input.contentVersion() < 1
            || shownAnswerRatedAboveAgain(input)) {
            throw new ReviewProblem(ReviewProblem.Kind.INVALID_RATING);
        }
    }

    private static boolean shownAnswerRatedAboveAgain(ReviewStore.Rating input) {
        return input.attemptMode() == AttemptMode.SHOWN && input.rating() != ReviewRating.AGAIN;
    }
}
