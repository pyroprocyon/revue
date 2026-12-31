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
            {"code":null,"on":false,"takenDown":false,"showsTest":true,"nextTest":null}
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
        assertThat(ana.link(deck).get("takenDown").asBoolean()).isTrue();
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
