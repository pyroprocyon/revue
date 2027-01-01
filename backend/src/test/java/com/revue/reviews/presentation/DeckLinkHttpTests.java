package com.revue.reviews.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountFixtures;
import com.revue.reviews.application.SharedDeckVisitors;
import jakarta.servlet.http.Cookie;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** The copy in memory lasts an hour here, so a change that a visitor sees reached them through that copy. */
@SpringBootTest(properties = {"revue.content.publish=false", "revue.public-reviewers.copy-lifetime=PT1H"})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
@ExtendWith(OutputCaptureExtension.class)
class DeckLinkHttpTests {
    private static final String PRIVATE_SOURCE = "private-source-sentinel";
    private static final String PRIVATE_EXAM = "private-exam-sentinel";
    private static final JsonMapper JSON = JsonMapper.builder().build();
    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private TransactionTemplate transactions;
    @Autowired
    private SharedDeckVisitors visitors;

    @Test
    void visitorSeesTheDeckAndItsFirstFiveCardsOnlyWhileTheLinkIsOn(CapturedOutput output) throws Exception {
        var ana = new Learner();
        String deck = ana.deck("Cell Biology", 6);
        assertThat(ana.link(deck)).isEqualTo(JSON.readTree("""
            {"code":null,"on":false,"blocked":null,"blockedWord":null,"showsTest":true,"nextTest":null,
             "wrongAnswerReports":0}
            """));

        var on = ana.saveLink(deck, true, true);
        String code = on.get("code").asString();
        assertThat(on.get("on").asBoolean()).isTrue();
        assertThat(code).matches("[a-hjkmnp-z2-9]{8}");

        var page = visit(code);
        assertThat(page.getStatus()).isEqualTo(200);
        assertThat(page.getHeader("Cache-Control")).isEqualTo("no-store");
        var shared = json(page);
        assertThat(shared.get("title").asString()).isEqualTo("Cell Biology");
        assertThat(shared.get("sharer").asString()).isEqualTo(ana.username);
        assertThat(shared.get("cardCount").asInt()).isEqualTo(6);
        assertThat(shared.get("nextTest").isNull()).isTrue();
        assertThat(shared.at("/cards").findValuesAsString("question"))
            .containsExactly("Question 1", "Question 2", "Question 3", "Question 4", "Question 5");
        assertThat(shared.at("/cards/0").propertyNames())
            .containsExactlyInAnyOrder("key", "question", "answer", "explanation", "memoryHook");
        assertThat(page.getContentAsString()).doesNotContain(PRIVATE_SOURCE, ana.id.toString());
        assertThat(shared.propertyNames())
            .containsExactlyInAnyOrder("code", "title", "sharer", "cardCount", "nextTest", "cards");

        ana.saveLink(deck, false, true);
        assertThat(visit(code).getStatus()).isEqualTo(404);
        assertThat(ana.saveLink(deck, true, true).get("code").asString()).isEqualTo(code);
        ana.saveLink(deck, true, true);
        assertThat(visit(code).getStatus()).isEqualTo(200);
        assertThat(StructuredEvents.named(output, "deck.link_changed"))
            .extracting(event -> event.at("/state/from").asString() + " to " + event.at("/state/to").asString())
            .containsExactly("off to on", "on to off", "off to on");
        assertThat(output.getAll()).doesNotContain(code);
    }

    @Test
    void visitorsAreAnsweredFromMemoryUntilTheSharerChangesSomething() throws Exception {
        var ana = new Learner();
        String deck = ana.deck("Cell Biology", 5);
        String code = ana.saveLink(deck, true, true).get("code").asString();
        assertThat(visit(code).getStatus()).isEqualTo(200);

        jdbc.update("update decks set title = 'Changed behind the copy' where id = ?", Long.parseLong(deck));
        jdbc.update("update deck_links set code = 'zzzzzzzz' where deck_id = ?", Long.parseLong(deck));

        assertThat(json(visit(code)).get("title").asString()).isEqualTo("Cell Biology");
        assertThat(visit("zzzzzzzz").getStatus()).isEqualTo(404);

        ana.send(patch("/api/v1/decks/" + deck), Map.of("title", "Genetics"));

        assertThat(json(visit("zzzzzzzz")).get("title").asString()).isEqualTo("Genetics");
        assertThat(visit(code).getStatus()).isEqualTo(404);
    }

    @Test
    void turningTheLinkOffAgainReachesVisitorsWhoStillGotTheOldCopy() throws Exception {
        var ana = new Learner();
        String deck = ana.deck("Cell Biology", 5);
        String code = ana.saveLink(deck, true, true).get("code").asString();
        jdbc.update("update deck_links set turned_on = false where deck_id = ?", Long.parseLong(deck));
        assertThat(visit(code).getStatus()).isEqualTo(200);

        ana.saveLink(deck, false, true);

        assertThat(visit(code).getStatus()).isEqualTo(404);
    }

    @Test
    void theLinkIsOffWhileTheAccountIsSuspended() throws Exception {
        var ana = new Learner();
        String code = ana.saveLink(ana.deck("Cell Biology", 5), true, true).get("code").asString();

        jdbc.update("update users set suspended_at = now() where id = ?", ana.id);
        transactions.executeWithoutResult(started -> visitors.showChanges(ana.id));

        assertThat(visit(code).getStatus()).isEqualTo(404);
    }

    @Test
    void changesToCardsShowToTheNextVisitor() throws Exception {
        var ana = new Learner();
        String deck = ana.deck("Cell Biology", 5);
        String code = ana.saveLink(deck, true, true).get("code").asString();
        var cards = json(ana.send(get("/api/v1/decks/" + deck + "/cards"))).get("items");
        String first = cards.at("/0/id").asString();

        ana.send(
            patch("/api/v1/cards/" + first).header("X-Content-Version", 1),
            Map.of("question", "Edited question", "answer", "Answer"));
        assertThat(json(visit(code)).at("/cards/0/question").asString()).isEqualTo("Edited question");

        ana.send(delete("/api/v1/cards/" + first));
        assertThat(json(visit(code)).get("cardCount").asInt()).isEqualTo(4);
        assertThat(json(visit(code)).get("cards").isEmpty()).isTrue();

        ana.addCard(deck, "Another question");
        assertThat(json(visit(code)).at("/cards/4/question").asString()).isEqualTo("Another question");

        ana.send(
            post("/api/v1/decks/" + deck + "/import").header("Idempotency-Key", UUID.randomUUID()),
            Map.of("cards", List.of(Map.of("question", "Imported", "answer", "Answer"))));
        assertThat(json(visit(code)).get("cardCount").asInt()).isEqualTo(6);
    }

    @Test
    void theLinkIsOffWhileItsDeckIsInRecentlyDeleted() throws Exception {
        var ana = new Learner();
        String deck = ana.deck("Cell Biology", 5);
        String code = ana.saveLink(deck, true, true).get("code").asString();
        UUID deletion = UUID.randomUUID();
        var selected = json(ana.send(get("/api/v1/decks"))).get("items");

        ana.send(
            post("/api/v1/decks/deletions").header("Idempotency-Key", deletion),
            Map.of("decks", selected, "action", "DELETE"));
        assertThat(visit(code).getStatus()).isEqualTo(404);

        ana.send(post("/api/v1/decks/deletions/" + deletion + "/undo"));
        assertThat(visit(code).getStatus()).isEqualTo(200);

        ana.send(delete("/api/v1/decks/" + deck));
        assertThat(visit(code).getStatus()).isEqualTo(404);
    }

    @Test
    void theLinkIsOffWhileTheAccountWaitsForDeletion() throws Exception {
        var ana = new Learner();
        String deck = ana.deck("Cell Biology", 5);
        String code = ana.saveLink(deck, true, true).get("code").asString();
        assertThat(visit(code).getStatus()).isEqualTo(200);

        ana.sendForm(post("/api/v1/me/deletion").param("password", AccountFixtures.PASSWORD), 202);
        assertThat(visit(code).getStatus()).isEqualTo(404);

        ana.send(get("/api/v1/auth/csrf"));
        ana.sendForm(
            post("/api/v1/auth/login").param("username", ana.username).param("password", AccountFixtures.PASSWORD),
            409);
        ana.send(get("/api/v1/auth/csrf"));
        ana.sendForm(post("/api/v1/auth/deletion/cancel"), 200);
        assertThat(visit(code).getStatus()).isEqualTo(200);
    }

    @Test
    void theLinkShowsTheNearestTestWithoutItsNameUnlessTheSharerHidesIt() throws Exception {
        var ana = new Learner();
        String deck = ana.deck("Cell Biology", 5);
        String code = ana.saveLink(deck, true, true).get("code").asString();
        LocalDate today = LocalDate.now(ZoneId.of("Asia/Manila"));
        UUID midterm = UUID.randomUUID();

        ana.saveExam(midterm, today.plusDays(14), "EXAM", deck);
        assertThat(json(visit(code)).get("nextTest")).isEqualTo(nextTest(today.plusDays(14), "EXAM", 14));
        assertThat(visit(code).getContentAsString()).doesNotContain(PRIVATE_EXAM);

        ana.saveExam(UUID.randomUUID(), today.plusDays(2), "QUIZ", deck);
        assertThat(json(visit(code)).get("nextTest")).isEqualTo(nextTest(today.plusDays(2), "QUIZ", 2));
        assertThat(ana.link(deck).at("/nextTest/type").asString()).isEqualTo("QUIZ");

        ana.saveLink(deck, true, false);
        assertThat(json(visit(code)).get("nextTest").isNull()).isTrue();
        assertThat(ana.link(deck).at("/nextTest/type").asString()).isEqualTo("QUIZ");

        ana.saveLink(deck, true, true);
        jdbc.update("update exam_dates set exam_date = ? where exam_type = 'QUIZ'", today.minusDays(1));
        ana.send(delete("/api/v1/me/exams/" + midterm));
        assertThat(json(visit(code)).get("nextTest").isNull()).isTrue();
    }

    @Test
    void linkTakenDownStaysOffWhateverItsSharerDoes() throws Exception {
        var ana = new Learner();
        String deck = ana.deck("Cell Biology", 5);
        String code = ana.saveLink(deck, true, true).get("code").asString();
        jdbc.update("update deck_links set taken_down_at = now() where code = ?", code);
        ana.addCard(deck, "Another question");

        assertThat(visit(code).getStatus()).isEqualTo(404);
        assertThat(ana.link(deck).get("on").asBoolean()).isFalse();
        assertThat(ana.link(deck).get("blocked").asString()).isEqualTo("KEPT_OFF");
        var refused = ana.send(put("/api/v1/decks/" + deck + "/link"), Map.of("on", true, "showsTest", true));
        assertThat(refused.getStatus()).isEqualTo(409);
        assertThat(json(refused).get("reason").asString()).isEqualTo("LINK_TAKEN_DOWN");
        assertThat(visit(code).getStatus()).isEqualTo(404);
    }

    @Test
    void onlyTheOwnerCanReadOrChangeTheLink() throws Exception {
        var ana = new Learner();
        var ben = new Learner();
        String deck = ana.deck("Cell Biology", 5);
        String code = ana.saveLink(deck, true, true).get("code").asString();
        String path = "/api/v1/decks/" + deck + "/link";

        assertThat(ben.send(get(path)).getStatus()).isEqualTo(404);
        assertThat(ben.send(put(path), Map.of("on", false, "showsTest", true)).getStatus()).isEqualTo(404);
        assertThat(json(ben.send(get("/api/v1/deck-links/" + code))).get("deckId").isNull()).isTrue();
        assertThat(json(ana.send(get("/api/v1/deck-links/" + code))).get("deckId").asString()).isEqualTo(deck);
        assertThat(ana.send(put(path), Map.of("on", true)).getStatus()).isEqualTo(422);
        assertThat(mvc.perform(get(path)).andReturn().getResponse().getStatus()).isEqualTo(401);
        assertThat(visit(code).getStatus()).isEqualTo(200);
    }

    private static JsonNode nextTest(LocalDate date, String type, long daysLeft) {
        return JSON.readTree("{\"date\":\"" + date + "\",\"type\":\"" + type + "\",\"daysLeft\":" + daysLeft + "}");
    }

    private MockHttpServletResponse visit(String code) throws Exception {
        return mvc.perform(get("/api/v1/shared-decks/" + code)).andReturn().getResponse();
    }

    private static JsonNode json(MockHttpServletResponse response) throws Exception {
        return JSON.readTree(response.getContentAsString());
    }

    @Test
    void classmateSavesTheirOwnCopy(CapturedOutput output) throws Exception {
        var ana = new Learner();
        String deck = ana.deck("Cell Biology", 6);
        String code = ana.saveLink(deck, true, true).get("code").asString();
        var ben = new Learner();
        assertThat(ben.visit(code)).isEqualTo(JSON.readTree("{\"deckId\":null,\"copyId\":null}"));

        var copy = ben.saveCopy(code);

        String copyId = copy.get("id").asString();
        assertThat(copyId).isNotEqualTo(deck);
        assertThat(copy.get("title").asString()).isEqualTo("Cell Biology");
        assertThat(copy.get("cardCount").asInt()).isEqualTo(6);
        assertThat(ben.visit(code).get("copyId").asString()).isEqualTo(copyId);
        assertThat(ana.visit(code)).isEqualTo(JSON.readTree("{\"deckId\":\"" + deck + "\",\"copyId\":null}"));
        var page = json(ben.send(get("/api/v1/decks/" + copyId + "/cards")));
        assertThat(page.at("/progress/newCards").asInt()).isEqualTo(6);
        assertThat(page.get("items").findValuesAsString("question"))
            .containsExactly("Question 1", "Question 2", "Question 3", "Question 4", "Question 5", "Question 6");
        assertThat(page.toString()).doesNotContain(PRIVATE_SOURCE);
        assertThat(jdbc.queryForList("select distinct origin from cards where deck_id = ?", String.class, id(copyId)))
            .containsExactly("COPIED");
        assertThat(originals(copyId)).isEqualTo(cardsAtVersion(deck));
        assertThat(StructuredEvents.named(output, "deck.copy_saved"))
            .extracting(event -> event.at("/entity/id").asString() + " " + event.at("/card/count").asString())
            .containsExactly(copyId + " 6");

        ana.addCard(deck, "Added later");
        ana.saveLink(deck, false, true);

        assertThat(ben.saveCopy(code)).isEqualTo(copy);
        assertThat(ben.deckCount()).isEqualTo(1);
    }

    @Test
    void ownerWhoSavesTheirOwnLinkGetsTheSameDeck() throws Exception {
        var ana = new Learner();
        String deck = ana.deck("Cell Biology", 5);
        String code = ana.saveLink(deck, true, true).get("code").asString();

        assertThat(ana.saveCopy(code).get("id").asString()).isEqualTo(deck);
        assertThat(ana.deckCount()).isEqualTo(1);
    }

    @Test
    void savedCopyKeepsExplanationsAndTipsButNoRatings() throws Exception {
        var ana = new Learner();
        String deck = ana.deck("Cell Biology", 0);
        var added = ana.send(
            post("/api/v1/decks/" + deck + "/cards"),
            Map.of(
                "question",
                "Q",
                "answer",
                "A",
                "explanation",
                "Why",
                "memoryHook",
                "Tip",
                "source",
                PRIVATE_SOURCE));
        jdbc.update("""
            insert into schedules(user_id, card_id, scheduler_id, scheduler_state) values (?, ?, 'test', '{}')
            """, ana.id, json(added).get("id").asLong());
        String code = ana.saveLink(deck, true, true).get("code").asString();
        var ben = new Learner();

        String copy = ben.saveCopy(code).get("id").asString();

        var card = json(ben.send(get("/api/v1/decks/" + copy + "/cards"))).at("/items/0");
        assertThat(card.get("explanation").asString()).isEqualTo("Why");
        assertThat(card.get("memoryHook").asString()).isEqualTo("Tip");
        assertThat(card.get("source").isNull()).isTrue();
        assertThat(jdbc.queryForObject("select count(*) from schedules where user_id = ?", Integer.class, ben.id))
            .isZero();
    }

    @Test
    void copyingAnotherCopyPointsToTheFirstOriginalUntilItsTextChanges() throws Exception {
        var ana = new Learner();
        String deck = ana.deck("Cell Biology", 2);
        var ben = new Learner();
        String copy = ben.saveCopy(ana.saveLink(deck, true, true).get("code").asString()).get("id").asString();
        long edited = jdbc.queryForObject("select max(id) from cards where deck_id = ?", Long.class, id(copy));
        ben.send(
            patch("/api/v1/cards/" + edited).header("X-Content-Version", 1),
            Map.of("question", "Ben's own question", "answer", "Answer"));
        var cara = new Learner();

        String second = cara.saveCopy(ben.saveLink(copy, true, true).get("code").asString()).get("id").asString();

        assertThat(originals(second)).containsExactly(cardsAtVersion(deck).getFirst(), edited + " v2");
    }

    @Test
    void deckCanBeSavedAgainOnceItsCopyIsDeleted() throws Exception {
        var ana = new Learner();
        String code = ana.saveLink(ana.deck("Cell Biology", 5), true, true).get("code").asString();
        var ben = new Learner();
        String first = ben.saveCopy(code).get("id").asString();
        ben.send(delete("/api/v1/decks/" + first));

        assertThat(ben.visit(code).get("copyId").isNull()).isTrue();
        assertThat(ben.saveCopy(code).get("id").asString()).isNotEqualTo(first);
    }

    @Test
    void takenDownDeckCannotBeSavedFromPagesThatStillShowIt() throws Exception {
        var ana = new Learner();
        String deck = ana.deck("Cell Biology", 5);
        String code = ana.saveLink(deck, true, true).get("code").asString();
        var ben = new Learner();
        jdbc.update("update deck_links set taken_down_at = now() where deck_id = ?", id(deck));
        assertThat(visit(code).getStatus()).isEqualTo(200);

        var refused = ben.send(post("/api/v1/deck-links/" + code + "/copy"));

        assertThat(refused.getStatus()).isEqualTo(404);
        assertThat(json(refused).get("reason").asString()).isEqualTo("NOT_FOUND");
        assertThat(ben.deckCount()).isZero();
    }

    @Test
    void savesNothingWhenTheCopyDoesNotFitTheAccount() throws Exception {
        var ana = new Learner();
        String code = ana.saveLink(ana.deck("Cell Biology", 5), true, true).get("code").asString();
        var ben = new Learner();
        String full = ben.deck("Almost full", 0);
        jdbc.update("""
            insert into cards(deck_id, position, question, answer, created_at, updated_at)
            select ?, n, 'Q', 'A', now(), now() from generate_series(1, 4996) n
            """, id(full));

        var refused = ben.send(post("/api/v1/deck-links/" + code + "/copy"));

        assertThat(refused.getStatus()).isEqualTo(409);
        assertThat(json(refused).get("reason").asString()).isEqualTo("CARD_LIMIT");
        assertThat(ben.deckCount()).isEqualTo(1);
    }

    @Test
    void savingNeedsAnAccount() throws Exception {
        var ana = new Learner();
        String code = ana.saveLink(ana.deck("Cell Biology", 5), true, true).get("code").asString();
        var visitor = mvc.perform(get("/api/v1/auth/csrf")).andReturn().getResponse().getCookie("XSRF-TOKEN");

        var refused = mvc
            .perform(
                post("/api/v1/deck-links/" + code + "/copy").cookie(visitor).header("X-XSRF-TOKEN", visitor.getValue()))
            .andReturn()
            .getResponse();

        assertThat(refused.getStatus()).isEqualTo(401);
    }

    @Test
    void examRemembersThatTheLinkGaveItsDateUntilTheDateChanges() throws Exception {
        var ben = new Learner();
        String deck = ben.deck("Cell Biology", 1);
        UUID exam = UUID.randomUUID();
        LocalDate day = LocalDate.now(ZoneId.of("Asia/Manila")).plusDays(14);
        var draft = Map.of(
            "name",
            "Cell Biology",
            "date",
            day.toString(),
            "type",
            "EXAM",
            "covers",
            List.of("deck-" + deck),
            "dateFromLink",
            true);

        assertThat(ben.send(put("/api/v1/me/exams/" + exam), draft).getStatus()).isEqualTo(200);
        ben.send(put("/api/v1/me/exams/" + exam), draft);
        assertThat(dateIsFromLink(exam)).isTrue();

        ben.saveExam(exam, day.plusDays(1), "EXAM", deck);
        assertThat(dateIsFromLink(exam)).isFalse();
    }

    private boolean dateIsFromLink(UUID exam) {
        return jdbc.queryForObject("select date_from_link from exam_dates where id = ?", Boolean.class, exam);
    }

    private List<String> originals(String copy) {
        return jdbc.queryForList(
            "select copied_card_id || ' v' || copied_version from cards where deck_id = ? order by id",
            String.class,
            id(copy));
    }

    private List<String> cardsAtVersion(String deck) {
        return jdbc.queryForList(
            "select id || ' v' || content_version from cards where deck_id = ? order by id",
            String.class,
            id(deck));
    }

    private static long id(String deck) {
        return Long.parseLong(deck);
    }

    private final class Learner {
        private final Map<String, Cookie> cookies = new ConcurrentHashMap<>();
        private final String username = UUID.randomUUID().toString().replace("-", "");
        private final UUID id;

        Learner() throws Exception {
            send(get("/api/v1/auth/csrf"));
            assertThat(send(AccountFixtures.verifyInvite()).getStatus()).isEqualTo(204);
            sendForm(
                post("/api/v1/auth/register").param("username", username).param("password", AccountFixtures.PASSWORD),
                200);
            id = jdbc.queryForObject("select id from users where username = ?", UUID.class, username);
            send(get("/api/v1/auth/csrf"));
        }

        String deck(String title, int cards) throws Exception {
            String deck = json(send(post("/api/v1/decks"), Map.of("title", title))).get("id").asString();
            for (int number = 1; number <= cards; number++) {
                addCard(deck, "Question " + number);
            }
            return deck;
        }

        void addCard(String deck, String question) throws Exception {
            var added = send(
                post("/api/v1/decks/" + deck + "/cards"),
                Map.of("question", question, "answer", "Answer", "source", PRIVATE_SOURCE));
            assertThat(added.getStatus()).isEqualTo(201);
        }

        JsonNode visit(String code) throws Exception {
            return json(send(get("/api/v1/deck-links/" + code)));
        }

        JsonNode saveCopy(String code) throws Exception {
            var saved = send(post("/api/v1/deck-links/" + code + "/copy"));
            assertThat(saved.getStatus()).as(saved.getContentAsString()).isEqualTo(201);
            return json(saved);
        }

        int deckCount() throws Exception {
            return json(send(get("/api/v1/decks"))).get("items").size();
        }

        JsonNode link(String deck) throws Exception {
            return json(send(get("/api/v1/decks/" + deck + "/link")));
        }

        JsonNode saveLink(String deck, boolean on, boolean showsTest) throws Exception {
            var saved = send(put("/api/v1/decks/" + deck + "/link"), Map.of("on", on, "showsTest", showsTest));
            assertThat(saved.getStatus()).isEqualTo(200);
            return json(saved);
        }

        void saveExam(UUID exam, LocalDate date, String type, String deck) throws Exception {
            var saved = send(
                put("/api/v1/me/exams/" + exam),
                Map.of("name", PRIVATE_EXAM, "date", date.toString(), "type", type, "covers", List.of("deck-" + deck)));
            assertThat(saved.getStatus()).isEqualTo(200);
        }

        void sendForm(MockHttpServletRequestBuilder request, int expectedStatus) throws Exception {
            var answer = send(request.contentType("application/x-www-form-urlencoded"));
            assertThat(answer.getStatus()).as(answer.getContentAsString()).isEqualTo(expectedStatus);
        }

        MockHttpServletResponse send(MockHttpServletRequestBuilder request, Map<String, ?> body) throws Exception {
            return send(request.contentType("application/json").content(JSON.writeValueAsString(body)));
        }

        MockHttpServletResponse send(MockHttpServletRequestBuilder request) throws Exception {
            if (!cookies.isEmpty()) {
                request.cookie(cookies.values().toArray(Cookie[]::new));
            }
            Cookie csrf = cookies.get("XSRF-TOKEN");
            if (csrf != null) {
                request.header("X-XSRF-TOKEN", csrf.getValue());
            }
            var response = mvc.perform(request).andReturn().getResponse();
            for (Cookie cookie : response.getCookies()) {
                if (cookie.getMaxAge() == 0) {
                    cookies.remove(cookie.getName());
                } else {
                    cookies.put(cookie.getName(), cookie);
                }
            }
            return response;
        }
    }
}
