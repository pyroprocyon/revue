package com.revue.reviews.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.revue.TestcontainersConfiguration;
import com.revue.reviews.application.ExamStore;
import com.revue.reviews.application.ReviewStore;
import java.time.Clock;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.transaction.TransactionTimedOutException;
import tools.jackson.databind.json.JsonMapper;

/** The warm-up reads Today from the real database, and a database failure during it doesn't stop the server. */
@SpringBootTest
@Import(TestcontainersConfiguration.class)
class TodayWarmUpTests {
    private static final RuntimeException DATABASE_FAILURE = new TransactionTimedOutException("slow start");

    private final Logger logger = (Logger) LoggerFactory.getLogger(TodayWarmUp.class);
    private final ListAppender<ILoggingEvent> events = new ListAppender<>();

    @Autowired
    private TodayWarmUp warmUp;
    @Autowired
    private ReviewStore reviews;
    @Autowired
    private ExamStore exams;
    @Autowired
    private JsonMapper json;
    @Autowired
    private Clock clock;

    @BeforeEach
    void captureEvents() {
        events.start();
        logger.addAppender(events);
    }

    @AfterEach
    void stopCapturing() {
        logger.detachAppender(events);
    }

    @Test
    void readsTodayForAnAccountThatDoesNotExist() {
        warmUp.afterSingletonsInstantiated();

        assertOutcome("success");
    }

    @Test
    void startupContinuesWhenTheCardQueueReadFails() {
        var failingReviews = mock(ReviewStore.class);
        when(failingReviews.queue(any(), any(), anyInt(), any(), anyBoolean(), any())).thenThrow(DATABASE_FAILURE);

        new TodayWarmUp(failingReviews, exams, json, clock).afterSingletonsInstantiated();

        assertOutcome("failure");
    }

    @Test
    void startupContinuesWhenAnExamReadFails() {
        var failingExams = mock(ExamStore.class);
        when(failingExams.choices(any())).thenThrow(DATABASE_FAILURE);

        new TodayWarmUp(reviews, failingExams, json, clock).afterSingletonsInstantiated();

        assertOutcome("failure");
    }

    private void assertOutcome(String outcome) {
        assertThat(events.list).singleElement()
            .satisfies(
                event -> assertThat(event.getKeyValuePairs())
                    .anyMatch(pair -> "event.outcome".equals(pair.key) && outcome.equals(pair.value)));
    }
}
