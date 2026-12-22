package com.revue.reviews.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountFixtures;
import com.revue.reviews.application.PracticeService;
import com.revue.reviews.infrastructure.persistence.ExpiredDeckCleanup;
import jakarta.servlet.http.Cookie;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.IntStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(properties = "revue.content.publish=false")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class PracticeHttpTests {
    private static final ZoneId MANILA = ZoneId.of("Asia/Manila");
    private static final String REVEALED = "{\"contentVersion\":1,\"outcome\":\"REVEALED\",\"revealMs\":4200}";
    private static final String SKIPPED = "{\"contentVersion\":1,\"outcome\":\"SKIPPED\"}";
    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    ExpiredDeckCleanup cleanup;
    @MockitoBean
    Clock clock;
    private final JsonMapper json = JsonMapper.builder().build();
    private final AtomicReference<Instant> now = new AtomicReference<>();

    @BeforeEach
    void setTime() {
        now.set(Instant.parse("2026-12-11T04:00:00Z"));
        when(clock.instant()).thenAnswer(_ -> now.get());
    }

    @Test
    void suggestsTheFiveNewestMissedOrHardRatingsOnCurrentTextInDeckOrder() throws Exception {
        var learner = new Browser();
        String deck = learner.createDeck("Cell transport");
        List<Long> cards = learner.importCards(deck, 25);
        Instant earlier = Instant.parse("2026-12-10T01:00:00Z");
        Instant later = earlier.plusSeconds(3600);

        long beyondFirstPage = cards.get(24);
        learner.logRating(beyondFirstPage, "AGAIN", 1, later.plusSeconds(60));
        long sameTimeOlderLog = cards.get(1);
        long sameTimeNewerLog = cards.get(0);
        learner.logRating(sameTimeOlderLog, "HARD", 1, earlier);
        learner.logRating(sameTimeNewerLog, "HARD", 1, earlier);
        long laterGood = cards.get(2);
        learner.logRating(laterGood, "HARD", 1, earlier);
        learner.logRating(laterGood, "GOOD", 1, later);
        long laterEasy = cards.get(3);
        learner.logRating(laterEasy, "AGAIN", 1, earlier);
        learner.logRating(laterEasy, "EASY", 1, later);
        long missedAfterGood = cards.get(4);
        learner.logRating(missedAfterGood, "GOOD", 1, earlier);
        learner.logRating(missedAfterGood, "AGAIN", 1, later);
        long editedSinceRating = cards.get(5);
        learner.logRating(editedSinceRating, "AGAIN", 1, later.plusSeconds(120));
        learner.editCard(editedSinceRating, 1);
        long ratedAfterEdit = cards.get(6);
        learner.editCard(ratedAfterEdit, 1);
        learner.logRating(ratedAfterEdit, "HARD", 2, later.plusSeconds(30));
        long shownAnswer = cards.get(7);
        learner.logShownAnswer(shownAnswer, later.plusSeconds(10));
        new Browser().logRating(cards.get(8), "AGAIN", 1, later);

        var suggestions = learner.json(get(deck + "/practice/suggestions"));

        assertThat(ids(suggestions))
            .containsExactly(sameTimeNewerLog, missedAfterGood, ratedAfterEdit, shownAnswer, beyondFirstPage);
        assertThat(suggestions.at("/items/0/rating").asString()).isEqualTo("HARD");
        assertThat(suggestions.at("/items/1/rating").asString()).isEqualTo("AGAIN");
        assertThat(suggestions.at("/items/2/card/contentVersion").asInt()).isEqualTo(2);
        assertThat(suggestions.at("/items/0/card/question").asString()).isEqualTo("Question 1");
    }

    @Test
    void emptySuggestionsDifferFromMissingOrForeignDecks() throws Exception {
        var learner = new Browser();
        var other = new Browser();
        String deck = learner.createDeck("Nothing missed yet");
        learner.importCards(deck, 3);
        String foreignDeck = other.createDeck("Someone else's");
        other.logRating(other.importCards(foreignDeck, 1).getFirst(), "AGAIN", 1, now.get().minusSeconds(60));

        var empty = learner.send(get(deck + "/practice/suggestions"));
        assertThat(empty.getResponse().getStatus()).isEqualTo(200);
        assertThat(body(empty).get("items").isEmpty()).isTrue();
        assertThat(empty.getResponse().getHeader("Cache-Control")).contains("no-store").contains("private");
        assertThat(learner.send(get(foreignDeck + "/practice/suggestions")).getResponse().getStatus()).isEqualTo(404);
        assertThat(learner.send(get("/api/v1/decks/9999999/practice/suggestions")).getResponse().getStatus())
            .isEqualTo(404);
    }

    @Test
    void practiceCardsComeOnlyFromTheLearnersOwnActiveDeck() throws Exception {
        var learner = new Browser();
        var other = new Browser();
        String deck = learner.createDeck("Picked cards");
        List<Long> picks = learner.importCards(deck, 3);
        String otherDeckOfTheLearner = learner.createDeck("Another deck");
        long cardInAnotherDeck = learner.importCards(otherDeckOfTheLearner, 1).getFirst();
        long foreignCard = other.importCards(other.createDeck("Foreign"), 1).getFirst();

        var card = learner.send(get(deck + "/practice/cards/" + picks.getFirst()));
        assertThat(card.getResponse().getStatus()).isEqualTo(200);
        assertThat(card.getResponse().getHeader("Cache-Control")).contains("no-store").contains("private");
        assertThat(body(card).get("question").asString()).isEqualTo("Question 1");
        assertThat(body(card).get("answer").asString()).isEqualTo("Answer 1");
        assertThat(body(card).get("source").asString()).isEqualTo("Notes, week 1");
        assertThat(body(card).get("contentVersion").asInt()).isEqualTo(1);

        var foreign = learner.send(get(deck + "/practice/cards/" + foreignCard));
        var missing = learner.send(get(deck + "/practice/cards/99999999"));
        var outsideDeck = learner.send(get(deck + "/practice/cards/" + cardInAnotherDeck));
        for (MvcResult unavailable : List.of(foreign, missing, outsideDeck)) {
            assertThat(unavailable.getResponse().getStatus()).isEqualTo(404);
            assertThat(body(unavailable).get("reason").asString()).isEqualTo("NOT_FOUND");
            assertThat(unavailable.getResponse().getContentAsString()).doesNotContain("Question");
        }
        assertThat(learner.send(get(deck + "/practice/cards/" + picks.get(1))).getResponse().getStatus())
            .isEqualTo(200);

        learner.editCard(picks.get(1), 1);
        assertThat(learner.json(get(deck + "/practice/cards/" + picks.get(1))).get("contentVersion").asInt())
            .isEqualTo(2);

        learner.deleteCard(deck, picks.get(2));
        assertThat(learner.send(get(deck + "/practice/cards/" + picks.get(2))).getResponse().getStatus())
            .isEqualTo(404);

        learner.deleteDeck(deck);
        assertThat(learner.send(get(deck + "/practice/cards/" + picks.getFirst())).getResponse().getStatus())
            .isEqualTo(404);
        assertThat(learner.send(get(deck + "/practice/suggestions")).getResponse().getStatus()).isEqualTo(404);
    }

    @Test
    void practiceLeavesSchedulesLogsAllowanceStudyDatesAndPauseUnchanged() throws Exception {
        var learner = new Browser();
        String deck = learner.createDeck("Paused deck");
        final long withInitialSchedule = learner.importCards(deck, 1).getFirst();
        long withoutSchedule = learner.addCard(deck, "Added later");
        String studied = learner.createDeck("Studied deck");
        long rated = learner.importCards(studied, 1).getFirst();
        assertThat(learner.rate(rated, "AGAIN").getResponse().getStatus()).isEqualTo(200);
        assertThat(learner.send(put(deck + "/archive")).getResponse().getStatus()).isEqualTo(204);
        assertThat(rowsFor("schedules", withoutSchedule)).isZero();

        final var before = storedStudy(learner, studied);
        for (long card : List.of(withInitialSchedule, withoutSchedule)) {
            assertThat(learner.send(get(deck + "/practice/cards/" + card)).getResponse().getStatus()).isEqualTo(200);
        }
        assertThat(learner.send(get(deck + "/practice/suggestions")).getResponse().getStatus()).isEqualTo(200);
        assertThat(ids(learner.json(get(studied + "/practice/suggestions")))).containsExactly(rated);
        assertThat(learner.send(get(studied + "/practice/cards/" + rated)).getResponse().getStatus()).isEqualTo(200);
        assertThat(learner.logPractice(deck, withInitialSchedule, REVEALED)).isEqualTo(204);
        assertThat(learner.logPractice(deck, withoutSchedule, SKIPPED)).isEqualTo(204);
        assertThat(learner.logPractice(studied, rated, REVEALED)).isEqualTo(204);

        assertThat(storedStudy(learner, studied)).isEqualTo(before);
        assertThat(rowsFor("schedules", withoutSchedule)).isZero();
        assertThat(learner.json(get(deck + "/cards")).at("/deck/archived").asBoolean()).isTrue();
    }

    @Test
    void eachRevealAndSkipLogsOneRow() throws Exception {
        var learner = new Browser();
        String deck = learner.createDeck("Cell transport");
        List<Long> cards = learner.importCards(deck, 2);
        long edited = cards.getFirst();
        learner.editCard(edited, 1);

        assertThat(learner.logPractice(deck, edited, """
            {"contentVersion": 2, "outcome": "REVEALED", "revealMs": 4200, "answerTyped": true}""")).isEqualTo(204);
        now.set(now.get().plusSeconds(60));
        assertThat(learner.logPractice(deck, cards.getLast(), """
            {"contentVersion": 1, "outcome": "SKIPPED", "revealMs": 900, "answerTyped": true}""")).isEqualTo(204);
        assertThat(learner.logPractice(deck, edited, """
            {"contentVersion": 2, "outcome": "REVEALED", "revealMs": 3000000000, "answerTyped": false}"""))
            .isEqualTo(204);
        assertThat(learner.logPractice(deck, edited, """
            {"contentVersion": 2, "outcome": "REVEALED", "revealMs": -5}""")).isEqualTo(204);

        assertThat(learner.practiceLog()).containsExactly(
            edited + " 2026-12-11T04:00:00Z v2 REVEALED 4200 true",
            cards.getLast() + " 2026-12-11T04:01:00Z v1 SKIPPED null null",
            edited + " 2026-12-11T04:01:00Z v2 REVEALED 300000 false",
            edited + " 2026-12-11T04:01:00Z v2 REVEALED null null");
    }

    @Test
    void refusesPracticeItCannotLogAndWritesNothing() throws Exception {
        var learner = new Browser();
        var other = new Browser();
        String deck = learner.createDeck("Cell transport");
        List<Long> cards = learner.importCards(deck, 2);
        final long elsewhere = learner.importCards(learner.createDeck("Another deck"), 1).getFirst();
        String foreignDeck = other.createDeck("Foreign");
        final long foreign = other.importCards(foreignDeck, 1).getFirst();

        for (String invalid : List.of(
            "{\"contentVersion\":1}",
            "{\"contentVersion\":1,\"outcome\":\"PEEKED\"}",
            "{\"contentVersion\":0,\"outcome\":\"REVEALED\"}",
            "{\"outcome\":\"REVEALED\"}")) {
            assertThat(learner.logPractice(deck, cards.getFirst(), invalid)).as(invalid).isEqualTo(422);
        }
        learner.deleteCard(deck, cards.getLast());
        assertThat(learner.logPractice(deck, cards.getLast(), REVEALED)).isEqualTo(404);
        assertThat(learner.logPractice(deck, elsewhere, REVEALED)).isEqualTo(404);
        assertThat(learner.logPractice(deck, foreign, REVEALED)).isEqualTo(404);
        assertThat(learner.logPractice(foreignDeck, foreign, REVEALED)).isEqualTo(404);
        assertThat(learner.logPractice("/api/v1/decks/9999999", cards.getFirst(), SKIPPED)).isEqualTo(404);
        learner.deleteDeck(deck);
        assertThat(learner.logPractice(deck, cards.getFirst(), REVEALED)).isEqualTo(404);
        assertThat(
            mvc.perform(
                post(deck + "/practice/cards/" + cards.getFirst() + "/reveals").contentType("application/json")
                    .content(REVEALED))
                .andReturn()
                .getResponse()
                .getStatus())
            .isEqualTo(403);
        assertThat(learner.practiceLog()).isEmpty();
        assertThat(other.practiceLog()).isEmpty();
    }

    @Test
    void stopsLoggingPastTheDailyLimitUntilTheNextManilaDay() throws Exception {
        var learner = new Browser();
        String deck = learner.createDeck("Cell transport");
        long card = learner.importCards(deck, 1).getFirst();
        Instant dayStart = Instant.parse("2026-12-10T16:00:00Z");
        Instant nextDay = Instant.parse("2026-12-11T16:00:00Z");
        learner.storePractice(card, dayStart.minusMillis(1), 5);
        learner.storePractice(card, dayStart, PracticeService.MAX_LOGGED_PER_DAY - 1);

        now.set(nextDay.minusMillis(1));
        assertThat(learner.logPractice(deck, 9_999_999, REVEALED)).as("a missing card below the limit").isEqualTo(404);
        assertThat(learner.logPractice(deck, card, REVEALED)).isEqualTo(204);
        assertThat(learner.practiceLog()).hasSize(5 + PracticeService.MAX_LOGGED_PER_DAY);
        assertThat(learner.logPractice(deck, card, REVEALED)).isEqualTo(204);
        assertThat(learner.practiceLog()).hasSize(5 + PracticeService.MAX_LOGGED_PER_DAY);

        now.set(nextDay);
        assertThat(learner.logPractice(deck, card, REVEALED)).isEqualTo(204);
        assertThat(learner.practiceLog()).hasSize(6 + PracticeService.MAX_LOGGED_PER_DAY);
    }

    @Test
    void practiceRowsSurviveUndoAndGoWithTheirDeckCardOrAccount() throws Exception {
        var learner = new Browser();
        String kept = learner.createDeck("Kept deck");
        List<Long> cards = learner.importCards(kept, 2);
        String deleted = learner.createDeck("Deleted deck");
        final long inDeletedDeck = learner.importCards(deleted, 1).getFirst();
        for (long card : cards) {
            learner.logPractice(kept, card, REVEALED);
        }
        learner.logPractice(deleted, inDeletedDeck, SKIPPED);

        UUID undone = learner.deleteDeck(deleted);
        assertThat(learner.send(post("/api/v1/decks/deletions/" + undone + "/undo")).getResponse().getStatus())
            .isEqualTo(200);
        assertThat(learner.practiceLog()).hasSize(3);

        learner.deleteDeck(deleted);
        learner.deleteCard(kept, cards.getLast());
        now.set(now.get().plus(Duration.ofHours(25)));
        cleanup.purgeExpired();
        assertThat(rowsFor("practice_reveals", inDeletedDeck)).isZero();
        assertThat(rowsFor("practice_reveals", cards.getLast())).isZero();
        assertThat(learner.practiceLog()).hasSize(1);

        long reviewerCard = jdbc.queryForObject("""
            with reviewer as (
                insert into sets(set_key, title, description, publisher_name, subject, created_at, updated_at)
                values (gen_random_uuid()::text, 'Reviewer', '', 'Revue', 'Biology', now(), now()) returning id
            )
            insert into cards(set_id, content_key, position, question, answer, created_at, updated_at)
            select id, gen_random_uuid()::text, 0, 'Question', 'Answer', now(), now() from reviewer returning id
            """, Long.class);
        learner.storePractice(reviewerCard, now.get(), 1);
        jdbc.update("delete from schedules where user_id = ?", learner.id);
        jdbc.update("delete from cards where deck_id in (select id from decks where owner_id = ?)", learner.id);
        assertThat(learner.practiceLog()).hasSize(1);
        jdbc.update("delete from decks where owner_id = ?", learner.id);
        jdbc.update("delete from users where id = ?", learner.id);
        assertThat(learner.practiceLog()).isEmpty();
    }

    private List<Map<String, Object>> storedStudy(Browser learner, String activeDeck) throws Exception {
        var rows = new ArrayList<Map<String, Object>>();
        rows.addAll(jdbc.queryForList("""
            select card_id, scheduler_state::text, recommended_review_date, next_review_date, last_reviewed_at,
                last_reviewed_content_version, version
            from schedules where user_id = ? order by card_id
            """, learner.id));
        rows.addAll(jdbc.queryForList("select * from review_logs where user_id = ? order by id", learner.id));
        rows.addAll(
            jdbc.queryForList("select first_study_date, second_study_date from users where id = ?", learner.id));
        var progress = learner.json(get(activeDeck + "/cards")).get("progress");
        rows.add(Map.of("newCardsLeftToday", progress.get("newCardsLeftToday").asLong()));
        return rows;
    }

    private long rowsFor(String table, long cardId) {
        return jdbc.queryForObject("select count(*) from " + table + " where card_id = ?", Long.class, cardId);
    }

    private static List<Long> ids(JsonNode suggestions) {
        var ids = new ArrayList<Long>();
        suggestions.get("items").forEach(item -> ids.add(item.at("/card/id").asLong()));
        return ids;
    }

    private JsonNode body(MvcResult result) throws Exception {
        return json.readTree(result.getResponse().getContentAsString());
    }

    private final class Browser {
        private final Map<String, Cookie> cookies = new ConcurrentHashMap<>();
        private final UUID id;

        Browser() throws Exception {
            send(get("/api/v1/auth/csrf"));
            String username = UUID.randomUUID().toString().replace("-", "");
            assertThat(send(AccountFixtures.verifyInvite()).getResponse().getStatus()).isEqualTo(204);
            var registered = send(
                post("/api/v1/auth/register").contentType("application/x-www-form-urlencoded")
                    .param("username", username)
                    .param("password", AccountFixtures.PASSWORD));
            assertThat(registered.getResponse().getStatus()).isEqualTo(200);
            id = jdbc.queryForObject("select id from users where username = ?", UUID.class, username);
            send(get("/api/v1/auth/csrf"));
        }

        String createDeck(String title) throws Exception {
            var created = send(post("/api/v1/decks"), Map.of("title", title));
            assertThat(created.getResponse().getStatus()).isEqualTo(201);
            return "/api/v1/decks/" + body(created).get("id").asString();
        }

        List<Long> importCards(String deck, int count) throws Exception {
            var cards = IntStream.rangeClosed(1, count)
                .mapToObj(
                    number -> Map.of(
                        "question",
                        "Question " + number,
                        "answer",
                        "Answer " + number,
                        "source",
                        "Notes, week " + number))
                .toList();
            var imported = send(
                post(deck + "/import").header("Idempotency-Key", UUID.randomUUID()),
                Map.of("cards", cards));
            assertThat(imported.getResponse().getStatus()).isEqualTo(201);
            return jdbc
                .queryForList(
                    "select id from cards where deck_id = ? order by id desc limit ?",
                    Long.class,
                    Long.parseLong(deck.substring(deck.lastIndexOf('/') + 1)),
                    count)
                .reversed();
        }

        long addCard(String deck, String question) throws Exception {
            var added = send(post(deck + "/cards"), Map.of("question", question, "answer", "Answer"));
            assertThat(added.getResponse().getStatus()).isEqualTo(201);
            return body(added).get("id").asLong();
        }

        void editCard(long cardId, int displayedVersion) throws Exception {
            var edited = send(
                patch("/api/v1/cards/" + cardId).header("X-Content-Version", displayedVersion),
                Map.of("question", "Edited question " + cardId, "answer", "Edited answer"));
            assertThat(edited.getResponse().getStatus()).isEqualTo(200);
        }

        void deleteCard(String deck, long cardId) throws Exception {
            var deleted = send(
                post(deck + "/cards/deletions").header("Idempotency-Key", UUID.randomUUID()),
                Map.of("cards", List.of(Map.of("id", Long.toString(cardId), "contentVersion", 1))));
            assertThat(deleted.getResponse().getStatus()).isEqualTo(200);
        }

        UUID deleteDeck(String deck) throws Exception {
            UUID deletion = UUID.randomUUID();
            var current = json(get(deck + "/cards")).get("deck");
            var deleted = send(
                post("/api/v1/decks/deletions").header("Idempotency-Key", deletion),
                Map.of("decks", List.of(current), "action", "DELETE"));
            assertThat(deleted.getResponse().getStatus()).isEqualTo(200);
            return deletion;
        }

        int logPractice(String deck, long cardId, String draft) throws Exception {
            return send(
                post(deck + "/practice/cards/" + cardId + "/reveals").contentType("application/json").content(draft))
                .getResponse()
                .getStatus();
        }

        void storePractice(long cardId, Instant practicedAt, int rows) {
            jdbc.update("""
                insert into practice_reveals(user_id, card_id, practiced_at, content_version, outcome)
                select ?, ?, ?, 1, 'SKIPPED' from generate_series(1, ?)
                """, id, cardId, Timestamp.from(practicedAt), rows);
        }

        List<String> practiceLog() {
            return jdbc.query(
                "select * from practice_reveals where user_id = ? order by id",
                (row, _) -> "%d %s v%d %s %s %s".formatted(
                    row.getLong("card_id"),
                    row.getTimestamp("practiced_at").toInstant(),
                    row.getInt("content_version"),
                    row.getString("outcome"),
                    row.getObject("reveal_ms"),
                    row.getObject("answer_typed")),
                id);
        }

        MvcResult rate(long cardId, String rating) throws Exception {
            return send(
                post("/api/v1/reviews/" + cardId),
                Map.of(
                    "rating",
                    rating,
                    "attemptMode",
                    "ANSWERED",
                    "requestId",
                    UUID.randomUUID().toString(),
                    "expectedVersion",
                    0,
                    "contentVersion",
                    1));
        }

        void logRating(long cardId, String rating, int contentVersion, Instant reviewedAt) {
            insertLog(id, cardId, rating, "ANSWERED", contentVersion, reviewedAt);
        }

        void logShownAnswer(long cardId, Instant reviewedAt) {
            insertLog(id, cardId, "AGAIN", "SHOWN", 1, reviewedAt);
        }

        JsonNode json(MockHttpServletRequestBuilder request) throws Exception {
            var result = send(request);
            assertThat(result.getResponse().getStatus()).isEqualTo(200);
            return body(result);
        }

        MvcResult send(MockHttpServletRequestBuilder request, Map<String, ?> jsonBody) throws Exception {
            return send(request.contentType("application/json").content(json.writeValueAsString(jsonBody)));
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

    private void insertLog(
        UUID learner,
        long cardId,
        String rating,
        String attemptMode,
        int contentVersion,
        Instant reviewedAt) {
        LocalDate reviewDay = reviewedAt.atZone(MANILA).toLocalDate();
        jdbc.update(
            """
                insert into review_logs(user_id, card_id, request_id, review_contract, rating, attempt_mode,
                    expected_schedule_version, reviewed_content_version, reviewed_at, local_review_date, scheduler_id,
                    recommended_review_date, next_review_date, schedule_version_after)
                values (?, ?, ?, 'mvp-1', ?, ?, 0, ?, ?, ?, 'test', ?, ?, 1)
                """,
            learner,
            cardId,
            UUID.randomUUID(),
            rating,
            attemptMode,
            contentVersion,
            Timestamp.from(reviewedAt),
            reviewDay,
            reviewDay.plusDays(1),
            reviewDay.plusDays(1));
    }
}
