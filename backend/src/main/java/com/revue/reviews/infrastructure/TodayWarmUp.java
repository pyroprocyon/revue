package com.revue.reviews.infrastructure;

import com.revue.reviews.application.ExamService.Exams;
import com.revue.reviews.application.ExamStore;
import com.revue.reviews.application.ReviewStore;
import com.revue.reviews.domain.DailyReviewScheduler;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/**
 * Under a local copy of the hosted service's 0.15 CPU limit, the first Today load after a start took 0.7 to 0.8
 * seconds, because most of its code had never run, and 0.3 to 0.5 seconds with this. It reads an empty Today for an
 * account that doesn't exist before the server accepts requests. A failure here only leaves that first load slower, so
 * it never stops the server. The image's training run has no database, so it turns this off.
 */
@Component
@ConditionalOnBooleanProperty(name = "revue.today.warm-up", matchIfMissing = true)
class TodayWarmUp implements SmartInitializingSingleton {
    private static final Logger LOG = LoggerFactory.getLogger(TodayWarmUp.class);
    private static final String EVENT_NAME = "study.today_warm_up";
    private static final UUID NO_ACCOUNT = new UUID(0, 0);
    private static final int SUMMARY_WITHOUT_CARDS = 0;

    private final ReviewStore reviews;
    private final ExamStore exams;
    private final JsonMapper json;
    private final Clock clock;

    TodayWarmUp(ReviewStore reviews, ExamStore exams, JsonMapper json, Clock clock) {
        this.reviews = reviews;
        this.exams = exams;
        this.json = json;
        this.clock = clock;
    }

    @Override
    public void afterSingletonsInstantiated() {
        long started = System.nanoTime();
        try {
            readAnEmptyToday();
            LOG.atInfo()
                .addKeyValue("event.name", EVENT_NAME)
                .addKeyValue("event.outcome", "success")
                .addKeyValue("event.duration", System.nanoTime() - started)
                .log("Today warm-up finished");
        } catch (RuntimeException failure) {
            LOG.atWarn()
                .addKeyValue("event.name", EVENT_NAME)
                .addKeyValue("event.outcome", "failure")
                .addKeyValue("event.duration", System.nanoTime() - started)
                .addKeyValue("error.type", failure.getClass().getName())
                .log("Today warm-up failed");
        }
    }

    private void readAnEmptyToday() {
        LocalDate today = DailyReviewScheduler.studyDate(clock.instant());
        json.writeValueAsBytes(reviews.queue(NO_ACCOUNT, today, SUMMARY_WITHOUT_CARDS, null, true, null).queue());
        exams.exams(NO_ACCOUNT);
        json.writeValueAsBytes(new Exams(today, today, List.of(), exams.choices(NO_ACCOUNT), null, null));
    }
}
