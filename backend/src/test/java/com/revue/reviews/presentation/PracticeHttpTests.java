package com.revue.reviews.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountFixtures;
import jakarta.servlet.http.Cookie;
import java.sql.Timestamp;
import java.time.Clock;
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
    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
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
    void practiceReadsLeaveSchedulesLogsAllowanceStudyDatesAndPauseUnchanged() throws Exception {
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

        assertThat(storedStudy(learner, studied)).isEqualTo(before);
        assertThat(rowsFor("schedules", withoutSchedule)).isZero();
        assertThat(learner.json(get(deck + "/cards")).at("/deck/archived").asBoolean()).isTrue();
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
                    .param("password", "kanjii"));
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

        void deleteDeck(String deck) throws Exception {
            var current = json(get(deck + "/cards")).get("deck");
            var deleted = send(
                post("/api/v1/decks/deletions").header("Idempotency-Key", UUID.randomUUID()),
                Map.of("decks", List.of(current), "action", "DELETE"));
            assertThat(deleted.getResponse().getStatus()).isEqualTo(200);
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
