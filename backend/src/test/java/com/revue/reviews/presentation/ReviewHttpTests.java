package com.revue.reviews.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountFixtures;
import com.revue.reviews.application.AnswerTimes;
import com.revue.reviews.application.ReviewStore;
import com.revue.reviews.domain.DailyReviewScheduler;
import com.zaxxer.hikari.HikariDataSource;
import jakarta.servlet.http.Cookie;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(properties = "revue.content.publish=false")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
@ExtendWith(OutputCaptureExtension.class)
class ReviewHttpTests {
    private static final String STUDY_SETTINGS_PATH = "/api/v1/me/study-settings";
    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    HikariDataSource pool;
    @MockitoSpyBean
    ReviewStore store;
    @Autowired
    PlatformTransactionManager transactions;
    @MockitoBean
    Clock clock;
    private final JsonMapper json = JsonMapper.builder().build();
    private final AtomicReference<Instant> now = new AtomicReference<>();

    @BeforeEach
    void setTime() {
        now.set(Instant.parse("2026-11-13T12:00:00.123456789Z"));
        when(clock.instant()).thenAnswer(_ -> now.get());
    }

    @Test
    void dailyNewCardLimitIsPrivateValidatedAndLoggedOnlyWhenChanged(CapturedOutput output) throws Exception {
        var learner = new Browser();
        assertThat(mvc.perform(get(STUDY_SETTINGS_PATH)).andReturn().getResponse().getStatus()).isEqualTo(401);
        assertThat(body(learner.send(get(STUDY_SETTINGS_PATH))).path("dailyNewCardLimit").asInt()).isEqualTo(10);
        for (String invalid : List.of("{}", "{\"dailyNewCardLimit\":15}", "{\"dailyNewCardLimit\":20.5}")) {
            assertThat(
                learner.send(put(STUDY_SETTINGS_PATH).contentType("application/json").content(invalid))
                    .getResponse()
                    .getStatus())
                .isEqualTo(422);
        }
        assertThat(
            mvc.perform(newCardLimit(20).cookie(learner.cookies.values().toArray(Cookie[]::new)))
                .andReturn()
                .getResponse()
                .getStatus())
            .isEqualTo(403);
        assertThat(body(learner.send(newCardLimit(20))).path("dailyNewCardLimit").asInt()).isEqualTo(20);
        assertThat(body(learner.send(newCardLimit(20))).path("dailyNewCardLimit").asInt()).isEqualTo(20);
        assertThat(body(learner.send(get(STUDY_SETTINGS_PATH))).path("dailyNewCardLimit").asInt()).isEqualTo(20);
        var other = new Browser();
        assertThat(body(other.send(get(STUDY_SETTINGS_PATH))).path("dailyNewCardLimit").asInt()).isEqualTo(10);
        var changes = StructuredEvents.named(output, "study.daily_new_card_limit_changed");
        assertThat(changes).hasSize(1);
        assertThat(changes.getFirst().at("/state/from").asInt()).isEqualTo(10);
        assertThat(changes.getFirst().at("/state/to").asInt()).isEqualTo(20);
    }

    @Test
    void changingTheLimitPreservesIntroducedCardsAndSharesRemainingAllowanceAcrossTheLibrary() throws Exception {
        var learner = new Browser();
        long set = publication(20);
        learner.save(set);
        var deck = body(
            learner.send(
                post("/api/v1/decks").contentType("application/json").content("{\"title\":\"Personal practice\"}")));
        String deckCards = "/api/v1/decks/" + deck.path("id").asString() + "/cards";
        final var personal = body(
            learner.send(
                post(deckCards).contentType("application/json")
                    .content("{\"question\":\"Question\",\"answer\":\"Answer\"}")));
        String queue = "/api/v1/cards/due";
        assertThat(body(learner.send(get(queue))).path("newCards").asInt()).isEqualTo(10);
        learner.send(newCardLimit(20));
        assertThat(body(learner.send(get(queue))).path("newCards").asInt()).isEqualTo(20);
        String setCards = "/api/v1/me/saved-sets/" + set + "/cards";
        assertNewCardsLeft(learner, 20, deckCards, setCards);

        var replay = rating("GOOD", 0);
        long personalCard = personal.path("id").asLong();
        assertThat(learner.rate(personalCard, replay).getResponse().getStatus()).isEqualTo(200);
        var cards = jdbc.queryForList("select id from cards where set_id = ? order by position", Long.class, set);
        for (long id : cards.subList(0, 10)) {
            assertThat(learner.rate(id, rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
        }
        assertNewCardsLeft(learner, 9, deckCards, setCards);
        learner.send(newCardLimit(10));
        assertThat(body(learner.send(get(queue))).path("newCards").asInt()).isZero();
        assertNewCardsLeft(learner, 0, deckCards, setCards);
        assertThat(body(learner.rate(cards.get(10), rating("GOOD", 0))).path("reason").asString())
            .isEqualTo("DAILY_LIMIT");
        assertThat(learner.rate(personalCard, replay).getResponse().getStatus()).isEqualTo(200);

        learner.send(newCardLimit(20));
        for (long id : cards.subList(10, 19)) {
            assertThat(learner.rate(id, rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
        }
        assertThat(body(learner.rate(cards.getLast(), rating("GOOD", 0))).path("reason").asString())
            .isEqualTo("DAILY_LIMIT");
        now.set(Instant.parse("2026-11-13T16:00:00Z"));
        assertNewCardsLeft(learner, 20, deckCards, setCards);
        assertThat(body(learner.send(get(queue))).path("newCards").asInt()).isOne();
    }

    private void assertNewCardsLeft(Browser learner, int expected, String... collections) throws Exception {
        for (String cards : collections) {
            assertThat(body(learner.send(get(cards))).at("/progress/newCardsLeftToday").asInt()).isEqualTo(expected);
        }
    }

    private MockHttpServletRequestBuilder newCardLimit(int limit) {
        return put(STUDY_SETTINGS_PATH).contentType("application/json")
            .content("{\"dailyNewCardLimit\":%d}".formatted(limit));
    }

    @Test
    void committedRatingDoesNotDependOnAnotherSessionWrite() throws Exception {
        var learner = new Browser();
        long set = publication(1);
        learner.save(set);
        long card = jdbc.queryForObject("select id from cards where set_id = ?", Long.class, set);
        var input = rating("GOOD", 0);
        jdbc.update(
            "update spring_session set last_access_time = last_access_time - 300000 where session_id = ?",
            learner.sessionId());
        jdbc.execute("""
            create function reject_late_session_write() returns trigger language plpgsql as $$
            begin
                if exists (select 1 from review_logs where request_id = '%s') then
                    raise exception 'Session store unavailable after commit';
                end if;
                return new;
            end $$
            """.formatted(input.requestId()));
        try {
            jdbc.execute("""
                create trigger reject_late_session_write before update on spring_session
                for each row execute function reject_late_session_write()
                """);
            assertThat(learner.rate(card, input).getResponse().getStatus()).isEqualTo(200);
        } finally {
            jdbc.execute("drop trigger if exists reject_late_session_write on spring_session");
            jdbc.execute("drop function reject_late_session_write()");
        }
        assertThat(
            jdbc.queryForObject("select count(*) from review_logs where request_id = ?", Long.class, input.requestId()))
            .isOne();
    }

    @Test
    void dueQueueAndRatingRecoverAfterSessionConnectionExhaustion(CapturedOutput output) throws Exception {
        var learner = new Browser();
        long set = publication(1);
        learner.save(set);
        long card = jdbc.queryForObject("select id from cards where set_id = ?", Long.class, set);
        var input = rating("GOOD", 0);
        var connections = new ArrayList<Connection>();
        try {
            for (int i = 0; i < pool.getMaximumPoolSize(); i++) {
                connections.add(pool.getConnection());
            }
            assertStudyUnavailable(learner.send(get("/api/v1/cards/due")));
            assertStudyUnavailable(learner.rate(card, input));
        } finally {
            for (var connection : connections) {
                connection.close();
            }
        }
        var events = StructuredEvents.named(output, "service.database_unavailable");
        assertThat(events).extracting(event -> event.at("/endpoint/group").asString())
            .containsExactly("study", "study");
        assertThat(events).allSatisfy(event -> {
            assertThat(event.at("/log/level").asString()).isEqualTo("WARN");
            assertThat(event.at("/event/outcome").asString()).isEqualTo("failure");
            assertThat(event.at("/error/message").asString()).contains("total=");
            assertThat(event.at("/error/stack_trace").isMissingNode()).isTrue();
            assertThat(event.at("/operation/id").asString()).isNotBlank();
        });
        assertUnchanged(learner.id);
        assertThat(body(learner.send(get("/api/v1/cards/due"))).at("/cards/0/id").asLong()).isEqualTo(card);
        var saved = learner.rate(card, input);
        assertThat(saved.getResponse().getStatus()).isEqualTo(200);
        assertThat(body(learner.rate(card, input))).isEqualTo(body(saved));
    }

    private static void assertStudyUnavailable(MvcResult result) {
        var response = result.getResponse();
        assertThat(response.getStatus()).isEqualTo(503);
        assertThat(response.getHeader("Retry-After")).isEqualTo("1");
        assertThat(response.getHeader("Cache-Control")).contains("private", "no-store");
        assertThat(response.getContentAsByteArray()).isEmpty();
    }

    @Test
    void ratingPersistsAndReplaysAfterRemovalWithoutLeakingAcrossAccounts(CapturedOutput output) throws Exception {
        var learner = new Browser();
        var other = new Browser();
        long set = publication(2);
        learner.save(set);
        other.save(set);
        JsonNode card = body(learner.send(get("/api/v1/cards/due"))).get("cards").get(0);
        long id = card.get("id").asLong();
        var input = rating("GOOD", 0);
        String first = learner.rate(id, input).getResponse().getContentAsString();
        assertThat(json.readTree(first).get("scheduleVersion").asLong()).isEqualTo(1);
        assertThat(json.readTree(first).get("nextReviewDate").asString()).isGreaterThan("2026-11-13");
        assertThat(learner.rate(id, input).getResponse().getContentAsString()).isEqualTo(first);
        assertThat(body(other.send(get("/api/v1/cards/due"))).get("newCards").asInt()).isEqualTo(2);
        assertThat(learner.rate(id, rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(409);
        assertThat(learner.rate(id, rating("GOOD", 1)).getResponse().getStatus()).isEqualTo(409);
        learner.send(delete("/api/v1/sets/" + set + "/save"));
        jdbc.update("update cards set retired_at = now() where id = ?", id);
        assertThat(learner.rate(id, input).getResponse().getContentAsString()).isEqualTo(first);
        assertThat(other.rate(id, input).getResponse().getStatus()).isEqualTo(404);
        assertThat(body(learner.send(get("/api/v1/cards/due"))).get("cards").isEmpty()).isTrue();
        assertThat(StructuredEvents.named(output, "review.saved")).hasSize(1);
        assertThat(output.getAll()).doesNotContain("private-review-content-sentinel");
        assertThat(jdbc.queryForObject("select first_study_date from users where id = ?", LocalDate.class, learner.id))
            .isEqualTo(LocalDate.of(2026, 11, 13));
    }

    @Test
    void answerTimesAreStoredInRangeAndNeverRefuseTheRating() throws Exception {
        var learner = new Browser();
        long set = publication(5);
        learner.save(set);
        var cards = jdbc.queryForList("select id from cards where set_id = ? order by position", Long.class, set);

        var reported = List.of(
            "\"revealMs\":4200,\"ratingMs\":0,\"answerTyped\":true",
            "\"revealMs\":300000,\"ratingMs\":300001,\"answerTyped\":false",
            "\"revealMs\":-1,\"ratingMs\":3000000000,\"answerTyped\":false",
            "\"revealMs\":null,\"ratingMs\":850,\"answerTyped\":null",
            "");
        var stored = List
            .of("4200, 0, true", "300000, 300000, false", "null, 300000, false", "null, 850, null", "null, null, null");
        for (int i = 0; i < reported.size(); i++) {
            var input = rating("GOOD", 0);
            assertThat(learner.rate(cards.get(i), input, reported.get(i)).getResponse().getStatus()).isEqualTo(200);
            assertThat(storedTimes(input)).isEqualTo(stored.get(i));
        }
    }

    @Test
    void retriesKeepTheFirstTimesAndStillRefuseAnotherRating() throws Exception {
        var learner = new Browser();
        long set = publication(2);
        learner.save(set);
        var cards = jdbc.queryForList("select id from cards where set_id = ? order by position", Long.class, set);
        String times = "\"revealMs\":4200,\"ratingMs\":900,\"answerTyped\":true";
        String otherTimes = "\"revealMs\":1,\"ratingMs\":2,\"answerTyped\":false";

        var timed = rating("GOOD", 0);
        String first = learner.rate(cards.getFirst(), timed, times).getResponse().getContentAsString();
        for (String retry : List.of(times, otherTimes, "")) {
            assertThat(learner.rate(cards.getFirst(), timed, retry).getResponse().getContentAsString())
                .isEqualTo(first);
        }
        assertThat(storedTimes(timed)).isEqualTo("4200, 900, true");
        var changed = ReviewStore.Rating.parse("EASY", "ANSWERED", timed.requestId(), 0, 1);
        assertThat(body(learner.rate(cards.getFirst(), changed, times)).path("reason").asString())
            .isEqualTo("REQUEST_REUSED");

        var savedWithoutTimes = rating("GOOD", 0);
        String untimed = learner.rate(cards.getLast(), savedWithoutTimes).getResponse().getContentAsString();
        assertThat(learner.rate(cards.getLast(), savedWithoutTimes, times).getResponse().getContentAsString())
            .isEqualTo(untimed);
        assertThat(storedTimes(savedWithoutTimes)).isEqualTo("null, null, null");
    }

    private String storedTimes(ReviewStore.Rating input) {
        return jdbc.queryForObject(
            "select reveal_ms, rating_ms, answer_typed from review_logs where request_id = ?",
            (row, _) -> row.getObject(1) + ", " + row.getObject(2) + ", " + row.getObject(3),
            input.requestId());
    }

    @Test
    void studyRhythmShowsThirtyManilaDatesFromTheLearnersConfirmedRatings() throws Exception {
        var learner = new Browser();
        var other = new Browser();
        long set = publication(4);
        learner.save(set);
        other.save(set);
        var cards = jdbc.queryForList("select id from cards where set_id = ? order by position", Long.class, set);

        now.set(Instant.parse("2026-11-06T16:00:00Z"));
        assertThat(learner.rate(cards.get(0), rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
        now.set(Instant.parse("2026-11-07T16:00:00Z"));
        assertThat(learner.rate(cards.get(1), rating("AGAIN", 0)).getResponse().getStatus()).isEqualTo(200);
        now.set(Instant.parse("2026-11-13T15:59:59Z"));
        assertThat(learner.rate(cards.get(2), rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
        assertThat(learner.rate(cards.get(3), rating("HARD", 0)).getResponse().getStatus()).isEqualTo(200);
        now.set(Instant.parse("2026-11-13T16:00:00Z"));
        assertThat(other.rate(cards.get(0), rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);

        var days = body(learner.send(get("/api/v1/cards/due"))).path("studyDays");
        assertThat(days.valueStream().map(day -> day.get("date").asString()).toList()).hasSize(30)
            .startsWith("2026-10-16")
            .endsWith("2026-11-14");
        assertThat(
            days.valueStream()
                .filter(day -> day.get("studied").asBoolean())
                .map(day -> day.get("date").asString())
                .toList())
            .containsExactly("2026-11-07", "2026-11-08", "2026-11-13");

        now.set(Instant.parse("2026-12-20T04:00:00Z"));
        var month = body(learner.send(get("/api/v1/cards/due"))).path("studyDays");
        assertThat(month.valueStream().map(day -> day.get("date").asString()).toList()).hasSize(30)
            .startsWith("2026-11-21")
            .endsWith("2026-12-20");
        assertThat(month.valueStream().noneMatch(day -> day.get("studied").asBoolean())).isTrue();
        assertThat(body(learner.send(get("/api/v1/cards/due?topic=set-" + set))).get("studyDays").isEmpty()).isTrue();

        var topicSummary = "/api/v1/cards/due?summaryOnly=true&topic=set-" + set;
        assertThat(body(learner.send(get(topicSummary))).get("daysStudied").asInt()).isEqualTo(3);
        assertThat(body(other.send(get(topicSummary))).get("daysStudied").asInt()).isEqualTo(1);
        assertThat(body(learner.send(get("/api/v1/cards/due?summaryOnly=true"))).get("daysStudied").isNull()).isTrue();
    }

    @Test
    void todayKeepsTheSameStudyDayBeforeAndAfterItsReviews() throws Exception {
        var learner = new Browser();
        long set = publication(4);
        learner.save(set);
        var today = "/api/v1/cards/due?summaryOnly=true";
        now.set(Instant.parse("2026-11-13T15:59:59Z"));
        assertThat(body(learner.send(get(today))).get("studyDay").asInt()).isEqualTo(1);
        long card = body(learner.send(get("/api/v1/cards/due"))).get("cards").get(0).get("id").asLong();
        assertThat(learner.rate(card, rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
        assertThat(body(learner.send(get(today))).get("studyDay").asInt()).isEqualTo(1);

        now.set(Instant.parse("2026-11-13T16:00:00Z"));
        assertThat(body(learner.send(get(today))).get("studyDay").asInt()).isEqualTo(2);
        for (String other : List.of("/api/v1/cards/due", today + "&topic=set-" + set)) {
            assertThat(body(learner.send(get(other))).get("studyDay").isNull()).isTrue();
        }
    }

    @Test
    void readyQueuesAndLibraryReadsDoNotWaitForAnotherStudyTransaction() throws Exception {
        var learner = new Browser();
        long set = publication(2);
        learner.save(set);
        long retiredCard = jdbc.queryForObject("select min(id) from cards where set_id = ?", Long.class, set);
        jdbc.update("update cards set retired_at = now() where id = ?", retiredCard);
        jdbc.update("delete from schedules where user_id = ? and card_id = ?", learner.id, retiredCard);
        doAnswer(call -> {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            return call.callRealMethod();
        }).when(store).queue(learner.id, DailyReviewScheduler.studyDate(now.get()), 0, null, true, null);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            new TransactionTemplate(transactions).executeWithoutResult(_ -> {
                jdbc.queryForObject("select id from users where id = ? for no key update", UUID.class, learner.id);
                var reads = workers.submit(() -> {
                    var queue = learner.send(get("/api/v1/cards/due?summaryOnly=true"));
                    var library = learner.send(get("/api/v1/me/saved-sets"));
                    assertThat(List.of(queue.getResponse().getStatus(), library.getResponse().getStatus()))
                        .containsExactly(200, 200);
                    var summary = body(queue);
                    assertThat(summary.get("totalCards").asInt()).isEqualTo(2);
                    assertThat(summary.get("availableCards").asInt()).isEqualTo(1);
                    return true;
                });
                org.assertj.core.api.Assertions
                    .assertThatCode(() -> reads.get(5, java.util.concurrent.TimeUnit.SECONDS))
                    .doesNotThrowAnyException();
            });
        }
        jdbc.update("update users set credential_version = credential_version + 1 where id = ?", learner.id);
        assertThat(learner.send(get("/api/v1/me/saved-sets")).getResponse().getStatus()).isEqualTo(401);
    }

    @Test
    void scheduleRepairRechecksCredentialsAfterTheQueueRead() throws Exception {
        var learner = new Browser();
        long set = publication(1);
        learner.save(set);
        jdbc.update("delete from schedules where user_id = ?", learner.id);
        var queueWasRead = new CountDownLatch(1);
        var credentialsChanged = new CountDownLatch(1);
        doAnswer(call -> {
            Object result = call.callRealMethod();
            queueWasRead.countDown();
            assertThat(credentialsChanged.await(5, TimeUnit.SECONDS)).isTrue();
            return result;
        }).when(store).queue(learner.id, DailyReviewScheduler.studyDate(now.get()), 0, null, true, null);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            var pending = workers.submit(() -> learner.send(get("/api/v1/cards/due?summaryOnly=true")));
            try {
                assertThat(queueWasRead.await(5, TimeUnit.SECONDS)).isTrue();
                jdbc.update("update users set credential_version = credential_version + 1 where id = ?", learner.id);
            } finally {
                credentialsChanged.countDown();
            }
            assertThat(pending.get(5, TimeUnit.SECONDS).getResponse().getStatus()).isEqualTo(401);
        }
        assertThat(jdbc.queryForObject("select count(*) from schedules where user_id = ?", Integer.class, learner.id))
            .isZero();
    }

    @Test
    void scopedQueueRepairsOnlyItsOwnMissingSchedules() throws Exception {
        var learner = new Browser();
        long first = publication(2);
        long second = publication(3);
        learner.save(first);
        learner.save(second);
        jdbc.update("delete from schedules where user_id = ?", learner.id);
        var queue = body(learner.send(get("/api/v1/cards/due?includeNew=true&topic=set-" + first)));
        assertThat(queue.get("cards").size()).isEqualTo(2);
        assertThat(jdbc.queryForList("""
            select distinct c.set_id from schedules s join cards c on c.id = s.card_id where s.user_id = ?
            """, Long.class, learner.id)).containsExactly(first);
        long card = queue.get("cards").get(0).get("id").asLong();
        assertThat(learner.rate(card, rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
        assertThat(body(learner.send(get("/api/v1/cards/due?summaryOnly=true"))).get("newCards").asInt()).isEqualTo(4);
    }

    @Test
    void summariesPreserveCountsWithoutReturningCardsAndInitializeMissingSchedules() throws Exception {
        var learner = new Browser();
        long set = publication(3);
        learner.save(set);
        var original = body(learner.send(get("/api/v1/cards/due")));
        long first = original.get("cards").get(0).get("id").asLong();
        long missing = original.get("cards").get(1).get("id").asLong();
        assertThat(learner.rate(first, rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
        jdbc.update("delete from schedules where user_id = ? and card_id = ?", learner.id, missing);
        var summary = body(learner.send(get("/api/v1/cards/due?summaryOnly=true")));
        assertThat(summary.get("cards").isEmpty()).isTrue();
        assertThat(summary.get("newCards").asInt()).isEqualTo(2);
        assertThat(summary.get("totalCards").asInt()).isEqualTo(3);
        assertThat(jdbc.queryForObject("select count(*) from schedules where user_id = ?", Integer.class, learner.id))
            .isEqualTo(3);
        assertThat(
            jdbc.queryForObject(
                "select version from schedules where user_id = ? and card_id = ?",
                Long.class,
                learner.id,
                first))
            .isEqualTo(1);
        var scoped = body(learner.send(get("/api/v1/cards/due?summaryOnly=true&includeNew=true&topic=set-" + set)));
        assertThat(scoped.get("cards").isEmpty()).isTrue();
        assertThat(scoped.get("newCards").asInt()).isEqualTo(2);
        assertThat(scoped.get("topicTitle").asString()).isNotBlank();
        String combinedPath = "/api/v1/cards/due?summaryOnly=true&pausedTopic=set-" + set;
        var combined = body(learner.send(get(combinedPath)));
        assertThat(combined.get("studyDays")).isEqualTo(summary.get("studyDays"));
        assertThat(combined.get("cards").isEmpty()).isTrue();
        for (String field : List.of("topicTitle", "dueCards", "newCards", "unintroducedCards")) {
            assertThat(combined.get("continuation").get(field)).isEqualTo(scoped.get(field));
        }
        var inaccessible = body(new Browser().send(get(combinedPath))).get("continuation");
        assertThat(inaccessible.get("newCards").asInt()).isZero();
        assertThat(inaccessible.path("topicTitle").isNull()).isTrue();
        var batch = body(learner.send(get("/api/v1/cards/due?includeNew=true&topic=set-" + set)));
        assertThat(batch.get("cards").size()).isEqualTo(2);
        assertThat(batch.get("cards").get(0).get("question").asString()).isNotBlank();
    }

    @Test
    void ratingsOnlyRewriteStudyDatesWhenAnotherDateCanBeRecorded() throws Exception {
        var learner = new Browser();
        long set = publication(4);
        learner.save(set);
        var ids = jdbc.queryForList("select id from cards where set_id = ? order by id", Long.class, set);
        assertThat(learner.rate(ids.get(0), rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
        String firstTuple = jdbc.queryForObject("select ctid::text from users where id = ?", String.class, learner.id);
        assertThat(learner.rate(ids.get(1), rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
        assertThat(jdbc.queryForObject("select ctid::text from users where id = ?", String.class, learner.id))
            .isEqualTo(firstTuple);
        now.set(Instant.parse("2026-11-14T12:00:00Z"));
        assertThat(learner.rate(ids.get(2), rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
        assertThat(jdbc.queryForObject("select second_study_date from users where id = ?", LocalDate.class, learner.id))
            .isEqualTo(LocalDate.of(2026, 11, 14));
        String secondTuple = jdbc.queryForObject("select ctid::text from users where id = ?", String.class, learner.id);
        assertThat(learner.rate(ids.get(3), rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
        assertThat(jdbc.queryForObject("select ctid::text from users where id = ?", String.class, learner.id))
            .isEqualTo(secondTuple);
    }

    @Test
    void duplicateAndCompetingRatingsHaveOneWinner() throws Exception {
        var learner = new Browser();
        long set = publication(2);
        learner.save(set);
        var cards = body(learner.send(get("/api/v1/cards/due"))).get("cards");
        long first = cards.get(0).get("id").asLong();
        var input = rating("AGAIN", 0);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            var duplicates = workers.invokeAll(
                List.<Callable<MvcResult>>of(() -> learner.rate(first, input), () -> learner.rate(first, input)));
            assertThat(duplicates.get(0).get().getResponse().getStatus()).isEqualTo(200);
            assertThat(duplicates.get(0).get().getResponse().getContentAsString())
                .isEqualTo(duplicates.get(1).get().getResponse().getContentAsString());
            long second = cards.get(1).get("id").asLong();
            var competitors = workers.invokeAll(
                List.<Callable<Integer>>of(
                    () -> learner.rate(second, rating("HARD", 0)).getResponse().getStatus(),
                    () -> learner.rate(second, rating("EASY", 0)).getResponse().getStatus()));
            assertThat(List.of(competitors.get(0).get(), competitors.get(1).get())).containsExactlyInAnyOrder(200, 409);
        }
        assertThat(jdbc.queryForObject("select count(*) from review_logs where user_id = ?", Integer.class, learner.id))
            .isEqualTo(2);
        assertThat(jdbc.queryForObject("select sum(version) from schedules where user_id = ?", Long.class, learner.id))
            .isEqualTo(2);
    }

    @Test
    void lastDailySlotIsSerializedAndRemovalNeverRefundsIt() throws Exception {
        var learner = new Browser();
        long set = publication(11);
        learner.save(set);
        var ids = jdbc.queryForList("select id from cards where set_id = ? order by id", Long.class, set);
        for (int i = 0; i < 9; i++) {
            assertThat(learner.rate(ids.get(i), rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
        }
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            var results = workers.invokeAll(
                List.<Callable<Integer>>of(
                    () -> learner.rate(ids.get(9), rating("GOOD", 0)).getResponse().getStatus(),
                    () -> learner.rate(ids.get(10), rating("GOOD", 0)).getResponse().getStatus()));
            assertThat(List.of(results.get(0).get(), results.get(1).get())).containsExactlyInAnyOrder(200, 409);
        }
        var queue = body(learner.send(get("/api/v1/cards/due")));
        assertThat(queue.get("cards").isEmpty()).isTrue();
        var earliestSchedule = jdbc.queryForObject(
            "select min(next_review_date) from schedules where user_id = ? and version > 0",
            LocalDate.class,
            learner.id);
        assertThat(earliestSchedule).isAfter(LocalDate.parse("2026-11-14"));
        assertThat(queue.get("nextReviewDate").asString()).isEqualTo(earliestSchedule.toString());
        assertThat(queue.get("unintroducedCards").asInt()).isEqualTo(1);
        var paused = body(learner.send(get("/api/v1/cards/due?summaryOnly=true&pausedTopic=set-" + set)))
            .get("continuation");
        assertThat(paused.get("newCards").asInt()).isZero();
        assertThat(paused.get("unintroducedCards").asInt()).isOne();
        learner.send(delete("/api/v1/sets/" + set + "/save"));
        long replacement = publication(1);
        learner.save(replacement);
        assertThat(body(learner.send(get("/api/v1/cards/due"))).get("newCards").asInt()).isZero();
        learner.save(set);
        assertThat(jdbc.queryForObject("select sum(version) from schedules where user_id = ?", Long.class, learner.id))
            .isEqualTo(10);
    }

    @Test
    void queueInitializesNewCardsAndRetiredSetsKeepActiveCards() throws Exception {
        var learner = new Browser();
        long set = publication(2);
        learner.save(set);
        addCard(set, 2);
        jdbc.update("update sets set retired_at = now(), save_allowed = false where id = ?", set);
        var queue = body(learner.send(get("/api/v1/cards/due")));
        assertThat(queue.get("newCards").asInt()).isEqualTo(3);
        learner.send(get("/api/v1/cards/due"));
        assertThat(jdbc.queryForObject("select count(*) from schedules where user_id = ?", Integer.class, learner.id))
            .isEqualTo(3);
        long card = queue.get("cards").get(0).get("id").asLong();
        assertThat(learner.rate(card, rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
    }

    @Test
    void queueOrdersOverdueBeforeDueBeforeNewAndBoundsTheBatch() throws Exception {
        var learner = new Browser();
        long set = publication(8);
        learner.save(set);
        List<Long> ids = jdbc.queryForList("select id from cards where set_id = ? order by position", Long.class, set);
        assertThat(learner.rate(ids.get(6), rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
        assertThat(learner.rate(ids.get(7), rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
        LocalDate today = now.get().atZone(java.time.ZoneId.of("Asia/Manila")).toLocalDate();
        jdbc.update(
            "update schedules set next_review_date = ? where user_id = ? and card_id = ?",
            today,
            learner.id,
            ids.get(6));
        jdbc.update(
            "update schedules set next_review_date = ? where user_id = ? and card_id = ?",
            today.minusDays(2),
            learner.id,
            ids.get(7));
        var queue = body(learner.send(get("/api/v1/cards/due")));
        assertThat(queue.get("cards").valueStream().map(card -> card.get("id").asLong()).toList())
            .containsExactly(ids.get(7), ids.get(6), ids.get(0), ids.get(1), ids.get(2));
        assertThat(queue.get("dueCards").asInt()).isEqualTo(2);
        assertThat(queue.get("newCards").asInt()).isEqualTo(6);
        assertThat(body(learner.send(get("/api/v1/cards/due?limit=1"))).get("cards").size()).isEqualTo(1);
        for (int limit : List.of(0, 6)) {
            var rejected = learner.send(get("/api/v1/cards/due?limit=" + limit));
            assertThat(rejected.getResponse().getStatus()).isEqualTo(422);
            assertThat(body(rejected).get("reason").asString()).isEqualTo("INVALID_LIMIT");
        }
        jdbc.update("update cards set retired_at = now() where set_id = ?", set);
        var unavailable = body(learner.send(get("/api/v1/cards/due")));
        assertThat(unavailable.get("totalCards").asInt()).isEqualTo(8);
        assertThat(unavailable.get("availableCards").asInt()).isZero();
        assertThat(unavailable.get("nextReviewDate").isNull()).isTrue();
        assertThat(learner.rate(ids.get(0), rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(404);
        assertThat(jdbc.queryForObject("select count(*) from review_logs where user_id = ?", Integer.class, learner.id))
            .isEqualTo(2);
    }

    @Test
    void unsupportedRatingOrAttemptModeIsRejectedWithoutSaving() throws Exception {
        var learner = new Browser();
        long set = publication(1);
        long card = jdbc.queryForObject("select id from cards where set_id = ?", Long.class, set);
        learner.save(set);

        for (String submission : List
            .of(submission("PERFECT", "ANSWERED"), submission("good", "ANSWERED"), submission("GOOD", "GUESSED"))) {
            var result = learner
                .send(post("/api/v1/reviews/" + card).contentType("application/json").content(submission));

            assertThat(result.getResponse().getStatus()).as(submission).isEqualTo(422);
            assertThat(body(result).get("reason").asString()).as(submission).isEqualTo("INVALID_RATING");
        }
        assertThat(jdbc.queryForObject("select count(*) from review_logs where user_id = ?", Integer.class, learner.id))
            .isZero();
    }

    private static String submission(String rating, String attemptMode) {
        return """
            {"rating":"%s","attemptMode":"%s","requestId":"%s","expectedVersion":0,"contentVersion":1}
            """.formatted(rating, attemptMode, UUID.randomUUID());
    }

    @Test
    void topicPickerListsDueCollectionsAndScopedBatchesKeepTheirOwnCards() throws Exception {
        var learner = new Browser();
        long first = publication(3);
        long second = publication(2);
        long newOnly = publication(1);
        for (long set : List.of(first, second, newOnly)) {
            learner.save(set);
        }
        var firstCards = jdbc
            .queryForList("select id from cards where set_id = ? order by position", Long.class, first);
        var secondCards = jdbc
            .queryForList("select id from cards where set_id = ? order by position", Long.class, second);
        for (long card : List.of(firstCards.get(0), firstCards.get(1), secondCards.get(0))) {
            assertThat(learner.rate(card, rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
        }
        jdbc.update(
            "update schedules set next_review_date = date '2026-11-12' where user_id = ? and card_id in (?, ?)",
            learner.id,
            firstCards.get(0),
            secondCards.get(0));
        var due = body(learner.send(get("/api/v1/cards/due")));
        assertThat(due.get("topics").valueStream().map(topic -> topic.get("id").asString()).toList())
            .containsExactlyInAnyOrder("set-" + first, "set-" + second);
        assertThat(due.get("topics").valueStream().map(topic -> topic.get("dueCards").asInt()).toList())
            .containsExactly(1, 1);

        String path = "/api/v1/cards/due?topic=set-" + first;
        var topic = body(learner.send(get(path)));
        assertThat(topic.get("cards").valueStream().map(card -> card.get("id").asLong()).toList())
            .containsExactly(firstCards.getFirst());
        assertThat(topic.get("newCards").asInt()).isZero();
        var started = body(learner.send(get(path + "&includeNew=true")));
        assertThat(started.get("cards").valueStream().map(card -> card.get("id").asLong()).toList())
            .containsExactly(firstCards.getFirst(), firstCards.getLast());
        var other = new Browser();
        assertThat(body(other.send(get(path + "&includeNew=true"))).get("cards").isEmpty()).isTrue();
        assertThat(learner.send(get("/api/v1/cards/due?topic=wrong-1")).getResponse().getStatus()).isEqualTo(422);
    }

    @Test
    void topicsWithTiedOldestCardsFollowTheQueueOrder() throws Exception {
        var learner = new Browser();
        long older = publication(1);
        long newer = publication(1);
        jdbc.update("update sets set title = 'Zoology', created_at = timestamptz '2026-01-01Z' where id = ?", older);
        jdbc.update("update sets set title = 'Algebra', created_at = timestamptz '2026-02-01Z' where id = ?", newer);
        long olderCard = jdbc.queryForObject("select id from cards where set_id = ?", Long.class, older);
        long newerCard = jdbc.queryForObject("select id from cards where set_id = ?", Long.class, newer);
        for (long set : List.of(older, newer)) {
            learner.save(set);
        }
        for (long card : List.of(olderCard, newerCard)) {
            assertThat(learner.rate(card, rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
        }
        jdbc.update("update schedules set next_review_date = date '2026-11-12' where user_id = ?", learner.id);

        var due = body(learner.send(get("/api/v1/cards/due")));

        assertThat(due.get("cards").get(0).get("id").asLong()).isEqualTo(olderCard);
        assertThat(due.get("topics").valueStream().map(topic -> topic.get("id").asString()).toList())
            .containsExactly("set-" + older, "set-" + newer);
    }

    @Test
    void validationAndAccessNeverWriteAndReusedRequestsAreRefused() throws Exception {
        var learner = new Browser();
        long set = publication(1);
        long card = jdbc.queryForObject("select id from cards where set_id = ?", Long.class, set);
        assertThat(learner.rate(card, rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(404);
        learner.save(set);
        var shown = ReviewStore.Rating.parse("GOOD", "SHOWN", UUID.randomUUID(), 0, 1);
        assertThat(learner.rate(card, shown).getResponse().getStatus()).isEqualTo(422);
        assertThat(
            mvc.perform(
                post("/api/v1/reviews/" + card).contentType("application/json")
                    .content(json.writeValueAsString(rating("GOOD", 0))))
                .andReturn()
                .getResponse()
                .getStatus())
            .isEqualTo(403);
        assertThat(mvc.perform(get("/api/v1/cards/due")).andReturn().getResponse().getStatus()).isEqualTo(401);
        var input = rating("GOOD", 0);
        assertThat(learner.rate(card, input).getResponse().getStatus()).isEqualTo(200);
        var changed = ReviewStore.Rating.parse("EASY", "ANSWERED", input.requestId(), 0, 1);
        assertThat(body(learner.rate(card, changed)).get("reason").asString()).isEqualTo("REQUEST_REUSED");
    }

    @Test
    void ratingEditedTextIsRefusedWithTheCurrentCardAndTheRevisedAttemptCountsOnce() throws Exception {
        var learner = new Browser();
        long set = publication(1);
        learner.save(set);
        long card = jdbc.queryForObject("select id from cards where set_id = ?", Long.class, set);
        jdbc.update("""
            update cards set question = 'Revised question', answer = 'Revised answer', explanation = 'Why it changed',
                memory_hook = 'Remember the revision', source = 'Revision notes', content_version = 2
            where id = ?
            """, card);
        var queued = body(learner.send(get("/api/v1/cards/due").param("includeNew", "true"))).get("cards").get(0);

        var refused = learner.rate(card, rating("GOOD", 0));

        assertThat(refused.getResponse().getStatus()).isEqualTo(409);
        JsonNode problem = body(refused);
        assertThat(problem.get("reason").asString()).isEqualTo("CONTENT_CHANGED");
        assertThat(problem.get("card")).isEqualTo(queued);
        assertThat(problem.get("card").get("question").asString()).isEqualTo("Revised question");
        assertThat(problem.get("card").get("contentVersion").asInt()).isEqualTo(2);
        assertThat(problem.get("card").get("version").asLong()).isZero();
        assertUnchanged(learner.id);
        var revised = ReviewStore.Rating.parse("GOOD", "ANSWERED", UUID.randomUUID(), 0, 2);
        assertThat(learner.rate(card, revised).getResponse().getStatus()).isEqualTo(200);
        assertThat(
            jdbc.queryForObject(
                "select reviewed_content_version from review_logs where user_id = ?",
                Integer.class,
                learner.id))
            .isEqualTo(2);
    }

    @Test
    void anExactRetryAfterAnEditReturnsTheSavedRatingWithoutCountingItAgain() throws Exception {
        var learner = new Browser();
        long set = publication(1);
        learner.save(set);
        long card = jdbc.queryForObject("select id from cards where set_id = ?", Long.class, set);
        var input = rating("GOOD", 0);
        var saved = learner.rate(card, input);
        jdbc.update("update cards set question = 'Revised question', content_version = 2 where id = ?", card);

        var retried = learner.rate(card, input);

        assertThat(retried.getResponse().getStatus()).isEqualTo(200);
        assertThat(body(retried)).isEqualTo(body(saved));
        assertThat(jdbc.queryForObject("select count(*) from review_logs where user_id = ?", Integer.class, learner.id))
            .isOne();
        assertThat(jdbc.queryForObject("select version from schedules where user_id = ?", Long.class, learner.id))
            .isOne();
    }

    @Test
    void anEditCommittingDuringTheRatingIsSeenBeforeTheRatingIsAccepted() throws Exception {
        var learner = new Browser();
        long set = publication(1);
        learner.save(set);
        long card = jdbc.queryForObject("select id from cards where set_id = ?", Long.class, set);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            var pending = new AtomicReference<java.util.concurrent.Future<MvcResult>>();
            new TransactionTemplate(transactions).executeWithoutResult(_ -> {
                jdbc.update("update cards set question = 'Concurrent edit', content_version = 2 where id = ?", card);
                var editor = jdbc.queryForObject("select pg_backend_pid()", Integer.class);
                pending.set(workers.submit(() -> learner.rate(card, rating("GOOD", 0))));
                org.awaitility.Awaitility.await()
                    .atMost(java.time.Duration.ofSeconds(5))
                    .until(() -> jdbc.queryForObject("""
                        select count(*) from pg_stat_activity
                        where datname = current_database() and ? = any(pg_blocking_pids(pid))
                        """, Integer.class, editor) > 0);
            });
            var result = pending.get().get(5, java.util.concurrent.TimeUnit.SECONDS);
            assertThat(result.getResponse().getStatus()).isEqualTo(409);
            var problem = body(result);
            assertThat(problem.get("reason").asString()).isEqualTo("CONTENT_CHANGED");
            assertThat(problem.get("card").get("question").asString()).isEqualTo("Concurrent edit");
            assertThat(problem.get("card").get("contentVersion").asInt()).isEqualTo(2);
            assertUnchanged(learner.id);
        }
    }

    @Test
    void duplicateWriteLeavesTransactionUsableAndReviewUnchanged() throws Exception {
        var learner = new Browser();
        long set = publication(1);
        learner.save(set);
        long card = jdbc.queryForObject("select id from cards where set_id = ?", Long.class, set);
        var input = rating("GOOD", 0);
        learner.rate(card, input);
        new TransactionTemplate(transactions).executeWithoutResult(_ -> {
            var original = store.logged(learner.id, input.requestId()).orElseThrow();
            var saved = original.result();
            var duplicate = new ReviewStore.Rating(
                input.rating(),
                input.attemptMode(),
                input.requestId(),
                saved.scheduleVersion(),
                input.contentVersion());
            var attempted = new ReviewStore.Result(
                saved.cardId(),
                saved.requestId(),
                saved.reviewedAt(),
                saved.recommendedReviewDate(),
                saved.nextReviewDate(),
                saved.scheduleVersion() + 1);
            assertThat(
                store.saveRating(
                    learner.id,
                    duplicate,
                    new AnswerTimes(null, null, null),
                    attempted,
                    LocalDate.of(2026, 11, 13),
                    DailyReviewScheduler.PROFILE,
                    "{}"))
                .isFalse();
            assertThat(store.logged(learner.id, input.requestId()).orElseThrow()).isEqualTo(original);
            assertThat(
                jdbc.queryForObject(
                    "select version from schedules where user_id = ? and card_id = ?",
                    Long.class,
                    learner.id,
                    card))
                .isEqualTo(saved.scheduleVersion());
        });
    }

    @Test
    void savedEventWaitsForCommitAndIsDiscardedOnRollback(CapturedOutput output) throws Exception {
        var learner = new Browser();
        long set = publication(1);
        learner.save(set);
        long card = jdbc.queryForObject("select id from cards where set_id = ?", Long.class, set);
        var input = rating("GOOD", 0);
        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            try {
                assertThat(learner.rate(card, input).getResponse().getStatus()).isEqualTo(200);
            } catch (Exception failure) {
                throw new IllegalStateException(failure);
            }
            assertThat(store.logged(learner.id, input.requestId())).isPresent();
            assertThat(StructuredEvents.named(output, "review.saved")).isEmpty();
            status.setRollbackOnly();
        });
        assertUnchanged(learner.id);
        assertThat(StructuredEvents.named(output, "review.saved")).isEmpty();
        assertThat(learner.rate(card, input).getResponse().getStatus()).isEqualTo(200);
        assertThat(StructuredEvents.named(output, "review.saved")).hasSize(1);
    }

    @Test
    void conditionalMissRollsBackLogAndStudyDates(CapturedOutput output) throws Exception {
        var learner = new Browser();
        long set = publication(1);
        learner.save(set);
        long card = jdbc.queryForObject("select id from cards where set_id = ?", Long.class, set);
        jdbc.execute(
            "create function reject_review_update() returns trigger language plpgsql as $$ begin return null; end $$");
        jdbc.execute("""
            create trigger reject_review_update before update on schedules
            for each row execute function reject_review_update()
            """);
        try {
            assertThat(learner.rate(card, rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(409);
            assertUnchanged(learner.id);
            assertThat(StructuredEvents.named(output, "review.saved")).isEmpty();
        } finally {
            jdbc.execute("drop trigger reject_review_update on schedules");
            jdbc.execute("drop function reject_review_update()");
        }
    }

    @Test
    void laterStudyDateFailureRollsBackScheduleAndLog(CapturedOutput output) throws Exception {
        var learner = new Browser();
        long set = publication(1);
        learner.save(set);
        long card = jdbc.queryForObject("select id from cards where set_id = ?", Long.class, set);
        jdbc.execute("""
            create function reject_study_date() returns trigger language plpgsql
            as $$ begin raise exception 'test rollback'; end $$
            """);
        jdbc.execute("""
            create trigger reject_study_date before update of first_study_date on users
            for each row execute function reject_study_date()
            """);
        try {
            assertThatThrownBy(() -> learner.rate(card, rating("GOOD", 0)))
                .hasRootCauseInstanceOf(org.postgresql.util.PSQLException.class);
            assertUnchanged(learner.id);
            assertThat(StructuredEvents.named(output, "review.saved")).isEmpty();
        } finally {
            jdbc.execute("drop trigger reject_study_date on users");
            jdbc.execute("drop function reject_study_date()");
        }
    }

    @Test
    void refusedSessionWritesNeverHideSavedRatings() throws Exception {
        var recent = new Browser();
        var due = new Browser();
        long set = publication(1);
        recent.save(set);
        due.save(set);
        long card = jdbc.queryForObject("select id from cards where set_id = ?", Long.class, set);
        jdbc.update(
            "update spring_session set last_access_time = last_access_time - 300000 where session_id = ?",
            due.sessionId());
        jdbc.execute("alter table spring_session add constraint reject_session_write check (false) not valid");
        try {
            assertThat(recent.rate(card, rating("GOOD", 0)).getResponse().getStatus()).isEqualTo(200);
            assertThatThrownBy(() -> due.rate(card, rating("GOOD", 0)))
                .hasRootCauseInstanceOf(org.postgresql.util.PSQLException.class);
        } finally {
            jdbc.execute("alter table spring_session drop constraint reject_session_write");
        }
        assertThat(jdbc.queryForObject("select count(*) from review_logs where user_id = ?", Integer.class, recent.id))
            .isOne();
        assertThat(jdbc.queryForObject("select version from schedules where user_id = ?", Long.class, recent.id))
            .isOne();
        assertUnchanged(due.id);
    }

    @Test
    void reloadedStateAdvancesOnLaterManilaDayAndKeepsStudyDates() throws Exception {
        var learner = new Browser();
        long set = publication(1);
        learner.save(set);
        long card = jdbc.queryForObject("select id from cards where set_id = ?", Long.class, set);
        var first = body(learner.rate(card, rating("AGAIN", 0)));
        LocalDate due = LocalDate.parse(first.get("nextReviewDate").asString());
        now.set(due.atStartOfDay(java.time.ZoneId.of("Asia/Manila")).toInstant());
        assertThat(body(learner.send(get("/api/v1/cards/due"))).get("dueCards").asInt()).isEqualTo(1);
        assertThat(learner.rate(card, rating("GOOD", 1)).getResponse().getStatus()).isEqualTo(200);
        assertThat(jdbc.queryForObject("select second_study_date from users where id = ?", LocalDate.class, learner.id))
            .isEqualTo(due);
        assertThat(jdbc.queryForObject("select version from schedules where user_id = ?", Long.class, learner.id))
            .isEqualTo(2);
    }

    @Test
    void waitingReviewUsesTimeAfterLockAndRechecksCredentials() throws Exception {
        for (boolean revoke : List.of(false, true)) {
            var learner = new Browser();
            long set = publication(1);
            learner.save(set);
            long card = jdbc.queryForObject("select id from cards where set_id = ?", Long.class, set);
            now.set(Instant.parse("2026-11-13T15:59:59Z"));
            try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
                var pending = new AtomicReference<java.util.concurrent.Future<MvcResult>>();
                new TransactionTemplate(transactions).executeWithoutResult(_ -> {
                    jdbc.queryForObject("select id from users where id = ? for no key update", UUID.class, learner.id);
                    pending.set(workers.submit(() -> learner.rate(card, rating("AGAIN", 0))));
                    org.awaitility.Awaitility.await()
                        .atMost(java.time.Duration.ofSeconds(5))
                        .until(() -> jdbc.queryForObject("""
                            select count(*) from pg_stat_activity
                            where datname = current_database() and wait_event_type = 'Lock'
                            and query like '%users%' and pid <> pg_backend_pid()
                            """, Integer.class) > 0);
                    now.set(Instant.parse("2026-11-13T16:00:01Z"));
                    if (revoke) {
                        jdbc.update(
                            "update users set credential_version = credential_version + 1 where id = ?",
                            learner.id);
                    }
                });
                var result = pending.get().get(5, java.util.concurrent.TimeUnit.SECONDS);
                assertThat(result.getResponse().getStatus()).isEqualTo(revoke ? 401 : 200);
                if (revoke) {
                    assertUnchanged(learner.id);
                } else {
                    assertThat(body(result).get("reviewedAt").asString()).isEqualTo("2026-11-13T16:00:01Z");
                    assertThat(body(result).get("nextReviewDate").asString()).isGreaterThan("2026-11-14");
                    assertThat(
                        jdbc.queryForObject(
                            "select first_study_date from users where id = ?",
                            LocalDate.class,
                            learner.id))
                        .isEqualTo(LocalDate.of(2026, 11, 14));
                }
            }
        }
    }

    private void assertUnchanged(UUID learner) {
        assertThat(jdbc.queryForObject("select count(*) from review_logs where user_id = ?", Integer.class, learner))
            .isZero();
        assertThat(jdbc.queryForObject("select sum(version) from schedules where user_id = ?", Long.class, learner))
            .isZero();
        assertThat(jdbc.queryForObject("select first_study_date from users where id = ?", LocalDate.class, learner))
            .isNull();
    }

    @Test
    void storedKeyIdeasStayHiddenBehindTheEmptyListThePreviousFrontendReads() throws Exception {
        var learner = new Browser();
        learner.save(publication(1));
        JsonNode card = body(learner.send(get("/api/v1/cards/due"))).get("cards").get(0);
        assertThat(
            jdbc.queryForObject(
                "select cardinality(key_ideas) from cards where id = ?",
                Integer.class,
                card.get("id").asLong()))
            .isOne();
        assertThat(card.get("keyIdeas").isArray()).isTrue();
        assertThat(card.get("keyIdeas").isEmpty()).isTrue();
    }

    private ReviewStore.Rating rating(String value, long version) {
        return ReviewStore.Rating.parse(value, "ANSWERED", UUID.randomUUID(), version, 1);
    }

    private long publication(int cards) {
        long id = jdbc.queryForObject("""
            insert into sets(set_key,title,description,publisher_name,subject,save_allowed,created_at,updated_at)
            values (?, 'Study test', '', 'Revue', 'History', true, now(), now()) returning id
            """, Long.class, UUID.randomUUID().toString());
        for (int i = 0; i < cards; i++) {
            addCard(id, i);
        }
        return id;
    }

    private void addCard(long set, int position) {
        jdbc.update(
            """
                insert into cards(set_id,content_key,position,question,answer,explanation,source,key_ideas,created_at,updated_at)
                values (?,?,?,'private-review-content-sentinel','Answer','','https://example.com',array['Answer'],now(),now())
                """,
            set,
            UUID.randomUUID().toString(),
            position);
    }

    private JsonNode body(MvcResult result) throws Exception {
        assertThat(result.getResponse().getHeader("Cache-Control")).contains("no-store");
        return json.readTree(result.getResponse().getContentAsString());
    }

    private final class Browser {
        private final Map<String, Cookie> cookies = new java.util.concurrent.ConcurrentHashMap<>();
        private final UUID id;

        Browser() throws Exception {
            send(get("/api/v1/auth/csrf"));
            String username = UUID.randomUUID().toString().replace("-", "");
            assertThat(send(AccountFixtures.verifyInvite()).getResponse().getStatus()).isEqualTo(204);
            var result = send(
                post("/api/v1/auth/register").contentType("application/x-www-form-urlencoded")
                    .param("username", username)
                    .param("password", AccountFixtures.PASSWORD));
            assertThat(result.getResponse().getStatus()).isEqualTo(200);
            id = jdbc.queryForObject("select id from users where username = ?", UUID.class, username);
            send(get("/api/v1/auth/csrf"));
        }

        void save(long set) throws Exception {
            assertThat(send(post("/api/v1/sets/" + set + "/save")).getResponse().getStatus()).isEqualTo(200);
        }

        MvcResult rate(long card, ReviewStore.Rating input) throws Exception {
            return send(
                post("/api/v1/reviews/" + card).contentType("application/json")
                    .content(json.writeValueAsString(input)));
        }

        /** Sends the rating with the JSON fields of its answer times, as the browser does. */
        MvcResult rate(long card, ReviewStore.Rating input, String times) throws Exception {
            String fields = json.writeValueAsString(input);
            String body = times.isEmpty() ? fields : fields.substring(0, fields.length() - 1) + "," + times + "}";
            return send(post("/api/v1/reviews/" + card).contentType("application/json").content(body));
        }

        String sessionId() {
            return new String(Base64.getDecoder().decode(cookies.get("SESSION").getValue()), StandardCharsets.UTF_8);
        }

        MvcResult send(MockHttpServletRequestBuilder request) throws Exception {
            if (!cookies.isEmpty()) {
                request.cookie(cookies.values().toArray(Cookie[]::new));
            }
            Cookie csrf = cookies.get("XSRF-TOKEN");
            if (csrf != null) {
                request.header("X-XSRF-TOKEN", csrf.getValue());
            }
            var result = mvc.perform(request).andReturn();
            for (Cookie cookie : result.getResponse().getCookies()) {
                if (cookie.getMaxAge() == 0) {
                    cookies.remove(cookie.getName());
                } else {
                    cookies.put(cookie.getName(), cookie);
                }
            }
            return result;
        }
    }
}
