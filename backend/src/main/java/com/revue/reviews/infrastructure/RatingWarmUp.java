package com.revue.reviews.infrastructure;

import com.revue.reviews.application.AnswerTimes;
import com.revue.reviews.application.LearnerAccess;
import com.revue.reviews.application.ReviewService;
import com.revue.reviews.application.ReviewStore;
import com.revue.reviews.domain.AttemptMode;
import com.revue.reviews.domain.DailyReviewScheduler;
import com.revue.reviews.domain.MemoryModel;
import com.revue.reviews.domain.ReviewRating;
import java.util.UUID;
import java.util.function.UnaryOperator;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.TransactionOperations;

/**
 * Under a local copy of the hosted service's 0.15 CPU limit, the first rating after a start took 0.6 to 0.8 seconds,
 * because most of its code had never run, and 0.1 to 0.2 seconds with this. It saves one rating by a made-up learner
 * before the server accepts requests, and rolls back everything it wrote. A failure here only leaves that first rating
 * slower, so it never stops the server. The image's training run has no database, so it turns this off.
 */
public final class RatingWarmUp implements SmartInitializingSingleton {
    private static final Logger LOG = LoggerFactory.getLogger(RatingWarmUp.class);
    private static final String EVENT_NAME = "study.rating_warm_up";
    private static final long NEW_CARD_SCHEDULE_VERSION = 0;
    private static final int NEW_CARD_CONTENT_VERSION = 1;

    private final UnaryOperator<UUID> newLearnerLock;
    private final ReviewService reviews;
    private final MemoryModel memoryModel;
    private final JdbcTemplate jdbc;
    private final TransactionOperations transactions;

    /** The lock revalidates a newly added account, like the one a learner's own rating takes. */
    public RatingWarmUp(
        UnaryOperator<UUID> newLearnerLock,
        ReviewService reviews,
        MemoryModel memoryModel,
        JdbcTemplate jdbc,
        TransactionOperations transactions) {
        this.newLearnerLock = newLearnerLock;
        this.reviews = reviews;
        this.memoryModel = memoryModel;
        this.jdbc = jdbc;
        this.transactions = transactions;
    }

    @Override
    public void afterSingletonsInstantiated() {
        long started = System.nanoTime();
        try {
            transactions.executeWithoutResult(this::rateOnceAndRollBack);
            LOG.atInfo()
                .addKeyValue("event.name", EVENT_NAME)
                .addKeyValue("event.outcome", "success")
                .addKeyValue("event.duration", System.nanoTime() - started)
                .log("Rating warm-up finished");
        } catch (RuntimeException failure) {
            LOG.atWarn()
                .addKeyValue("event.name", EVENT_NAME)
                .addKeyValue("event.outcome", "failure")
                .addKeyValue("event.duration", System.nanoTime() - started)
                .addKeyValue("error.type", failure.getClass().getName())
                .log("Rating warm-up failed");
        }
    }

    private void rateOnceAndRollBack(TransactionStatus transaction) {
        transaction.setRollbackOnly();
        var learner = UUID.randomUUID();
        long card = addLearnerWithOneNewCard(learner);
        var rating = new ReviewStore.Rating(
            ReviewRating.GOOD,
            AttemptMode.ANSWERED,
            UUID.randomUUID(),
            NEW_CARD_SCHEDULE_VERSION,
            NEW_CARD_CONTENT_VERSION);
        reviews.withLearner(signedInAs(learner)).rate(card, rating, new AnswerTimes(null, null, null));
        // A rollback skips the write of the learner's study date, which a commit would send.
        transaction.flush();
    }

    /** PostgreSQL checks foreign keys when a statement ends, so these inserts can share one. */
    private long addLearnerWithOneNewCard(UUID learner) {
        return jdbc.queryForObject(
            """
                with learner as (
                    insert into users(id, username, password_hash, created_at)
                    values (?, ?, '{none}none', now())
                    returning id
                ), deck as (
                    insert into decks(owner_id, title, created_at, updated_at)
                    select id, 'Warm-up', now(), now() from learner
                    returning id
                ), card as (
                    insert into cards(deck_id, position, question, answer, created_at, updated_at)
                    select id, 1, 'Question', 'Answer', now(), now() from deck
                    returning id
                )
                insert into schedules(user_id, card_id, scheduler_id, scheduler_state)
                select learner.id, card.id, ?, cast(? as jsonb) from learner cross join card
                returning card_id
                """,
            Long.class,
            learner,
            learner.toString().replace("-", ""),
            DailyReviewScheduler.PROFILE,
            memoryModel.initialState());
    }

    private LearnerAccess signedInAs(UUID learner) {
        return new LearnerAccess() {
            @Override
            public UUID current() {
                return learner;
            }

            @Override
            public UUID lockCurrent() {
                return newLearnerLock.apply(learner);
            }
        };
    }
}
