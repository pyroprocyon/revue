package com.revue.reviews.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.revue.TestcontainersConfiguration;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

/** The warm-up saves a real rating and leaves nothing behind, and a failure during it doesn't stop the server. */
@SpringBootTest
@Import(TestcontainersConfiguration.class)
class RatingWarmUpTests {
    private final Logger logger = (Logger) LoggerFactory.getLogger("com.revue");
    private final ListAppender<ILoggingEvent> events = new ListAppender<>();

    @Autowired
    private RatingWarmUp warmUp;
    @Autowired
    private JdbcTemplate jdbc;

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
    void savesOneRatingAndRollsEverythingBack() {
        long ratingsBefore = ratingIdsUsed();
        var rowsBefore = studyRows();

        warmUp.afterSingletonsInstantiated();

        assertThat(studyRows()).isEqualTo(rowsBefore);
        assertThat(ratingIdsUsed()).as("a rating was inserted before the rollback").isEqualTo(ratingsBefore + 1);
        assertThat(loggedEvents()).containsExactly("study.rating_warm_up success");
    }

    @Test
    void startupContinuesWhenTheRatingFails() {
        jdbc.execute("alter table review_logs rename to review_logs_unavailable");
        try {
            warmUp.afterSingletonsInstantiated();
        } finally {
            jdbc.execute("alter table review_logs_unavailable rename to review_logs");
        }

        assertThat(loggedEvents()).containsExactly("study.rating_warm_up failure");
    }

    private List<Long> studyRows() {
        return Stream.of("users", "decks", "cards", "schedules", "review_logs")
            .map(table -> jdbc.queryForObject("select count(*) from " + table, Long.class))
            .toList();
    }

    private long ratingIdsUsed() {
        return jdbc.queryForObject(
            "select case when is_called then last_value else 0 end from review_logs_id_seq",
            Long.class);
    }

    /** The daily jobs around noon in Manila log on their own thread. */
    private List<String> loggedEvents() {
        String testThread = Thread.currentThread().getName();
        return events.list.stream()
            .filter(event -> event.getThreadName().equals(testThread))
            .map(event -> field(event, "event.name") + " " + field(event, "event.outcome"))
            .toList();
    }

    private static Object field(ILoggingEvent event, String key) {
        return event.getKeyValuePairs()
            .stream()
            .filter(pair -> key.equals(pair.key))
            .map(pair -> pair.value)
            .findFirst()
            .orElseThrow();
    }
}
