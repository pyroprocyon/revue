package com.revue;

import static java.util.Map.entry;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import com.revue.identity.AccountBrowser;
import com.revue.identity.AccountFixtures;
import com.revue.identity.EmailTestConfiguration;
import com.revue.identity.EmailTestConfiguration.AdjustableClock;
import com.revue.identity.FakeResend;
import com.revue.reviews.domain.DailyReviewScheduler;
import java.time.Duration;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpMethod;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(properties = "revue.content.publish=false")
@AutoConfigureMockMvc
@Import({TestcontainersConfiguration.class, EmailTestConfiguration.class})
class AccountSeparationHttpTests {
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final String PRIVATE_TEXT = "only-for-the-owner";
    private static final String FORM = "application/x-www-form-urlencoded";

    /** Comes from the schema, so a new table with one of these columns is compared too. */
    private static final String SELECTS_OF_THE_OWNERS_ROWS = """
        select 'select ''users '' || saved::text from users saved where id = :owner'
        union all
        select format('select %L || saved::text from %I saved where %s', table_name || ' ', table_name,
            string_agg(case column_name
                when 'deck_id' then 'deck_id in (select id from decks where owner_id = :owner)'
                when 'card_id' then 'card_id in (
                    select cards.id from cards join decks on decks.id = cards.deck_id where owner_id = :owner)'
                else column_name || ' = :owner' end, ' or '))
        from information_schema.columns join information_schema.tables using (table_schema, table_name)
        where table_schema = 'public' and table_type = 'BASE TABLE'
            and column_name in ('owner_id', 'user_id', 'reporter_id', 'deck_id', 'card_id')
        group by table_name
        """;

    private static final Set<String> OPEN_TO_VISITORS = Set.of(
        "GET /sitemap.xml",
        "GET /api/v1/public-sets",
        "GET /api/v1/public-sets/catalog/subjects",
        "GET /api/v1/public-sets/catalog/onboarding",
        "GET /api/v1/public-sets/catalog/groups",
        "GET /api/v1/public-sets/{setKey}",
        "GET /api/v1/public-sets/{setKey}/demo-cards",
        "GET /api/v1/public-sets/{setKey}/link-image/{version}.jpg",
        "GET /api/v1/public-sets/share/{shareCode}/summary",
        "POST /api/v1/step-counts",
        "POST /api/v1/page-crashes",
        "GET /api/v1/auth/csrf",
        "GET /api/v1/auth/session",
        "GET /api/v1/auth/signup",
        "GET /api/v1/auth/invite",
        "POST /api/v1/auth/invite",
        "POST /api/v1/auth/register",
        "POST /api/v1/auth/login",
        "POST /api/v1/auth/password-reset",
        "POST /api/v1/auth/password-reset/confirm",
        "GET /api/v1/auth/deletion",
        "POST /api/v1/auth/deletion/cancel");

    private static final Set<String> OPEN_WITH_A_SECRET_LINK = Set.of(
        "GET /api/v1/shared-decks/{code}",
        "POST /api/v1/shared-decks/{code}/reports",
        "POST /api/v1/deck-links/{code}/reports",
        "POST /api/v1/deck-links/{code}/copy",
        "POST /api/v1/deck-check",
        "POST /api/v1/deck-check/decision");

    private static final Map<String, String> CHECKED_BY_ANOTHER_TEST = Map.of(
        "POST /api/v1/sets/{id}/save",
        "learnersWithTheSameReviewerKeepTheirOwnProgressAndSettings",
        "POST /api/v1/me/email",
        "askingForAnEmailCodeKeepsAnotherLearnersCode",
        "POST /api/v1/decks",
        "DeckHttpTests.createRetriesAreScopedToTheirOwnerAndCannotRecreateDeletedMaterial");

    private static final Map<String, Function<Owner, Attempt>> ATTEMPTS = Map.ofEntries(
        entry("GET /api/v1/me", _ -> ids()),
        entry("GET /api/v1/me/email", _ -> ids()),
        entry("POST /api/v1/me/email/resend", _ -> ids()),
        entry("POST /api/v1/me/email/confirm", owner -> ids().withForm("code=" + owner.emailedCode())),
        entry("POST /api/v1/me/email/cancel", _ -> ids()),
        entry("POST /api/v1/me/email/removal", _ -> ids().withForm("password=" + AccountFixtures.PASSWORD)),
        entry(
            "POST /api/v1/me/password",
            _ -> ids().withForm("newPassword=sampaguita-garland&currentPassword=" + AccountFixtures.PASSWORD)),
        entry("POST /api/v1/me/deletion", _ -> ids().withForm("password=" + AccountFixtures.PASSWORD)),
        entry("GET /api/v1/me/study-settings", _ -> ids()),
        entry("PUT /api/v1/me/study-settings", _ -> newCardLimit(10)),
        entry("GET /api/v1/me/aces", _ -> ids()),
        entry("GET /api/v1/cards/due", owner -> ids().withQuery("?includeNew=true&topic=deck-" + owner.deck)),
        entry("POST /api/v1/reviews/{cardId}", owner -> ids(owner.newCard).withBody(rating("GOOD", 0))),
        entry("GET /api/v1/decks", _ -> ids()),
        entry("PATCH /api/v1/decks/{id}", owner -> ids(owner.deck).withBody(Map.of("title", "Taken"))),
        entry(
            "PATCH /api/v1/decks/{id}/rename",
            owner -> ids(owner.deck).withBody(Map.of("title", "Taken", "expectedTitle", PRIVATE_TEXT))),
        entry("POST /api/v1/decks/bulk", owner -> ids().withBody(selectedDeck("PAUSE", owner.deck))),
        entry("PUT /api/v1/decks/{id}/archive", owner -> ids(owner.deck)),
        entry("DELETE /api/v1/decks/{id}/archive", owner -> ids(owner.pausedDeck)),
        entry("DELETE /api/v1/decks/{id}", owner -> ids(owner.deck)),
        entry("GET /api/v1/decks/deletions", _ -> ids()),
        entry("POST /api/v1/decks/deletions", owner -> ids().withBody(selectedDeck("DELETE", owner.deck))),
        entry("GET /api/v1/decks/deletions/{requestId}/items", owner -> ids(owner.deckDeletion)),
        entry("POST /api/v1/decks/deletions/{requestId}/undo", owner -> ids(owner.deckDeletion)),
        entry(
            "POST /api/v1/decks/deletions/{requestId}/restore",
            owner -> ids(owner.deckDeletion).withBody(Map.of("ids", List.of(owner.deletedDeck)))),
        entry("GET /api/v1/decks/{id}/link", owner -> ids(owner.deck)),
        entry("PUT /api/v1/decks/{id}/link", owner -> ids(owner.deck).withBody(Map.of("on", false, "showsTest", true))),
        entry("POST /api/v1/decks/{id}/link/reports/seen", owner -> ids(owner.deck)),
        entry("GET /api/v1/deck-links/{code}", owner -> ids(owner.linkCode)),
        entry("GET /api/v1/decks/{id}/cards", owner -> ids(owner.deck)),
        entry("POST /api/v1/decks/{id}/cards", owner -> ids(owner.deck).withBody(card("Added"))),
        entry(
            "POST /api/v1/decks/{id}/import",
            owner -> ids(owner.deck).withBody(Map.of("cards", List.of(card("Imported"))))),
        entry("PATCH /api/v1/cards/{id}", owner -> ids(owner.newCard).withBody(card("Edited"))),
        entry("DELETE /api/v1/cards/{id}", owner -> ids(owner.newCard)),
        entry(
            "POST /api/v1/decks/{id}/cards/bulk-delete",
            owner -> ids(owner.deck).withBody(selectedCard(owner.newCard))),
        entry(
            "POST /api/v1/decks/{id}/cards/bulk-delete/check",
            owner -> ids(owner.deck).withBody(selectedCard(owner.newCard))),
        entry(
            "POST /api/v1/decks/{id}/cards/deletions",
            owner -> ids(owner.deck).withBody(selectedCard(owner.newCard))),
        entry("GET /api/v1/decks/{id}/cards/deletions/{requestId}", owner -> ids(owner.deck, owner.cardDeletion)),
        entry("GET /api/v1/decks/{id}/cards/deletions/{requestId}/items", owner -> ids(owner.deck, owner.cardDeletion)),
        entry("POST /api/v1/decks/{id}/cards/deletions/{requestId}/undo", owner -> ids(owner.deck, owner.cardDeletion)),
        entry(
            "POST /api/v1/decks/{id}/cards/deletions/{requestId}/restore",
            owner -> ids(owner.deck, owner.cardDeletion).withBody(Map.of("ids", List.of(owner.deletedCard)))),
        entry("GET /api/v1/decks/{id}/practice/suggestions", owner -> ids(owner.deck)),
        entry("GET /api/v1/decks/{deckId}/practice/cards/{cardId}", owner -> ids(owner.deck, owner.newCard)),
        entry(
            "POST /api/v1/decks/{deckId}/practice/cards/{cardId}/reveals",
            owner -> ids(owner.deck, owner.newCard).withBody(Map.of("contentVersion", 1, "outcome", "SKIPPED"))),
        entry("GET /api/v1/me/exams", _ -> ids()),
        entry("GET /api/v1/me/exams/{id}/aces", owner -> ids(owner.nextExam)),
        entry(
            "PUT /api/v1/me/exams/{id}",
            owner -> ids(owner.nextExam).withBody(owner.exam("Renamed", "deck-" + owner.deck))),
        entry("DELETE /api/v1/me/exams/{id}", owner -> ids(owner.nextExam)),
        entry("PUT /api/v1/me/exams/{id}/result", owner -> ids(owner.pastExam).withBody(Map.of("feel", "WELL"))),
        entry("DELETE /api/v1/me/exams/{id}/result", owner -> ids(owner.answeredExam)),
        entry("PUT /api/v1/me/exams/{id}/ask-later", owner -> ids(owner.pastExam)),
        entry(
            "PUT /api/v1/me/exams/{id}/paused-decks",
            owner -> ids(owner.pastExam).withBody(Map.of("decks", List.of("deck-" + owner.deck)))),
        entry("GET /api/v1/sets/{id}/save", owner -> ids(owner.savedReviewer)),
        entry("DELETE /api/v1/sets/{id}/save", owner -> ids(owner.savedReviewer)),
        entry("GET /api/v1/me/saved-sets", _ -> ids()),
        entry("GET /api/v1/me/saved-sets/keys", _ -> ids()),
        entry("GET /api/v1/me/saved-sets/actions", owner -> ids().withQuery("?ids=" + owner.savedReviewer)),
        entry(
            "POST /api/v1/me/saved-sets/actions",
            owner -> ids().withBody(Map.of("action", "PAUSE", "reviewers", owner.selectedReviewers))),
        entry("GET /api/v1/me/saved-sets/{id}", owner -> ids(owner.savedReviewer)),
        entry("GET /api/v1/me/saved-sets/{id}/cards", owner -> ids(owner.savedReviewer)),
        entry("PUT /api/v1/me/saved-sets/{id}/pause", owner -> ids(owner.savedReviewer)),
        entry("DELETE /api/v1/me/saved-sets/{id}/pause", owner -> ids(owner.pausedReviewer)));

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    private RequestMappingHandlerMapping mappings;
    @Autowired
    private AdjustableClock clock;
    @Autowired
    private FakeResend inbox;

    @BeforeEach
    void startNewDayWithoutStudyOrEmailedCodes() {
        clock.startNextDayAtTenUtc();
    }

    @Test
    void everyAddressIsAttemptedOrListedAsHoldingNothingPrivate() {
        var listed = Stream
            .of(ATTEMPTS.keySet(), OPEN_TO_VISITORS, OPEN_WITH_A_SECRET_LINK, CHECKED_BY_ANOTHER_TEST.keySet())
            .flatMap(Set::stream)
            .toList();
        assertThat(listed)
            .as("Add a new address to ATTEMPTS with the owner's IDs, or to the list that says why it needs no attempt")
            .containsExactlyInAnyOrderElementsOf(servedAddresses());
    }

    static Stream<String> attemptedAddresses() {
        return ATTEMPTS.keySet().stream().sorted();
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("attemptedAddresses")
    void anotherLearnerNeitherSeesNorChangesTheOwnersData(String address) throws Exception {
        var stranger = signedUp();
        var owner = new Owner(stranger);
        var attempt = ATTEMPTS.get(address).apply(owner);
        var ownersRows = rowsOf(owner.id);

        var strangersAnswer = stranger.send(attempt.request(address)).getResponse();
        assertThat(strangersAnswer.getStatus()).as("another learner's %s", address).isLessThan(500);
        assertThat(strangersAnswer.getContentAsString()).as("another learner's %s", address)
            .doesNotContain(PRIVATE_TEXT);
        assertThat(rowsOf(owner.id)).as("the owner's rows after another learner's %s", address).isEqualTo(ownersRows);

        var ownersAnswer = succeeded(owner.browser, attempt.request(address));
        boolean sawOwnData = !ownersAnswer.getContentAsString().equals(strangersAnswer.getContentAsString());
        boolean changedOwnData = !rowsOf(owner.id).equals(ownersRows);
        assertThat(sawOwnData || changedOwnData)
            .as("%s must reach the data when the owner sends it, or the attempt above proves nothing", address)
            .isTrue();
    }

    @Test
    void learnersWithTheSameReviewerKeepTheirOwnProgressAndSettings() throws Exception {
        var stranger = signedUp();
        var owner = new Owner(stranger);
        final var ownersRows = rowsOf(owner.id);
        long reviewer = owner.savedReviewer;

        succeeded(stranger, ids(reviewer).request("POST /api/v1/sets/{id}/save"));
        succeeded(
            stranger,
            ids(owner.cardOf(reviewer)).withBody(rating("GOOD", 0)).request("POST /api/v1/reviews/{cardId}"));
        succeeded(
            stranger,
            ids(owner.nextExam).withBody(owner.exam("Mine", "set-" + reviewer)).request("PUT /api/v1/me/exams/{id}"));
        for (int dailyCards : List.of(20, 10)) {
            succeeded(stranger, newCardLimit(dailyCards).request("PUT /api/v1/me/study-settings"));
        }
        for (String action : List.of("PAUSE", "REMOVE")) {
            var selected = succeeded(
                stranger,
                ids().withQuery("?ids=" + reviewer).request("GET /api/v1/me/saved-sets/actions"));
            succeeded(
                stranger,
                ids().withBody(Map.of("action", action, "reviewers", JSON.readTree(selected.getContentAsString())))
                    .request("POST /api/v1/me/saved-sets/actions"));
        }

        assertThat(rowsOf(owner.id)).isEqualTo(ownersRows);
    }

    @Test
    void askingForAnEmailCodeKeepsAnotherLearnersCode() throws Exception {
        var stranger = signedUp();
        var owner = new Owner(stranger);
        var ownersRows = rowsOf(owner.id);

        succeeded(stranger, newAddress(UUID.randomUUID() + "@example.com").request("POST /api/v1/me/email"));

        assertThat(rowsOf(owner.id)).isEqualTo(ownersRows);
    }

    @Test
    void newLearnerStartsWithoutAnotherLearnersHistory() throws Exception {
        var newcomer = signedUp();
        var owner = new Owner(signedUp());
        var ownersAces = aces(owner.browser);
        assertThat(ownersAces.at("/bestJoker/question").asString()).isEqualTo(PRIVATE_TEXT);
        assertThat(ownersAces.get("memory").isObject()).isTrue();

        var aces = aces(newcomer);
        assertThat(aces.get("cardsStarted").asInt()).isZero();
        assertThat(aces.get("daysStudied").asInt()).isZero();
        assertThat(aces.get("cardsMissed").asInt()).isZero();
        assertThat(aces.get("jokersCaught").asInt()).isZero();
        assertThat(aces.get("bestJoker").isNull()).isTrue();
        assertThat(aces.get("longestMemory").isNull()).isTrue();
        assertThat(aces.get("memory").isNull()).isTrue();
        assertThat(aces.get("exams")).isEmpty();

        String today = succeeded(newcomer, ids().request("GET /api/v1/cards/due")).getContentAsString();
        assertThat(today).doesNotContain(PRIVATE_TEXT);
        assertThat(JSON.readTree(today).get("studyDays")).isNotEmpty()
            .allSatisfy(day -> assertThat(day.get("studied").asBoolean()).isFalse());

        succeeded(newcomer, ids(owner.pausedReviewer).request("POST /api/v1/sets/{id}/save"));
        assertThat(aces(newcomer).get("memory").isNull()).as("the owner has rated a card of this reviewer").isTrue();
    }

    private static JsonNode aces(AccountBrowser browser) throws Exception {
        return JSON.readTree(succeeded(browser, ids().request("GET /api/v1/me/aces")).getContentAsString());
    }

    private List<String> servedAddresses() {
        var addresses = new ArrayList<String>();
        mappings.getHandlerMethods().forEach((mapping, handler) -> {
            if (handler.getBeanType().getPackageName().startsWith("com.revue")) {
                addresses.addAll(addressesOf(mapping));
            }
        });
        return addresses;
    }

    private static List<String> addressesOf(RequestMappingInfo mapping) {
        var methods = mapping.getMethodsCondition().getMethods();
        assertThat(methods).as("HTTP methods of " + mapping).isNotEmpty();
        return methods.stream()
            .flatMap(method -> mapping.getPatternValues().stream().map(path -> method + " " + path))
            .toList();
    }

    private List<String> rowsOf(UUID owner) {
        String everyTable = String.join(" union all ", jdbc.queryForList(SELECTS_OF_THE_OWNERS_ROWS, String.class));
        return new NamedParameterJdbcTemplate(jdbc)
            .queryForList(everyTable + " order by 1", Map.of("owner", owner), String.class);
    }

    private AccountBrowser signedUp() throws Exception {
        var browser = new AccountBrowser(mvc);
        browser.invite();
        String username = UUID.randomUUID().toString().replace("-", "");
        succeeded(browser, AccountBrowser.signup(username, AccountFixtures.PASSWORD));
        browser.csrf();
        jdbc.update(
            "update users set email = ?, email_verified_at = now() where username = ?",
            username + "@example.com",
            username);
        return browser;
    }

    private static MockHttpServletResponse succeeded(AccountBrowser browser, MockHttpServletRequestBuilder request)
        throws Exception {
        var response = browser.send(request).getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isBetween(200, 299);
        return response;
    }

    private static Attempt ids(Object... ids) {
        return new Attempt(List.of(ids), "", "application/json", "{}");
    }

    private static Attempt newAddress(String address) {
        return ids().withForm("email=" + address + "&password=" + AccountFixtures.PASSWORD);
    }

    private static Attempt newCardLimit(int dailyCards) {
        return ids().withBody(Map.of("dailyNewCardLimit", dailyCards));
    }

    private static Map<String, ?> card(String question) {
        return Map.of("question", question, "answer", "Answer");
    }

    private static Map<String, ?> rating(String rating, int expectedVersion) {
        return Map.of(
            "rating",
            rating,
            "attemptMode",
            "ANSWERED",
            "requestId",
            UUID.randomUUID(),
            "expectedVersion",
            expectedVersion,
            "contentVersion",
            1);
    }

    private static Map<String, ?> selectedDeck(String action, String deck) {
        return Map.of("action", action, "decks", List.of(Map.of("id", deck, "title", PRIVATE_TEXT, "archived", false)));
    }

    private static Map<String, ?> selectedCard(String card) {
        return Map.of("cards", List.of(Map.of("id", card, "contentVersion", 1)));
    }

    private record Attempt(List<Object> ids, String query, String contentType, String content) {
        Attempt withQuery(String newQuery) {
            return new Attempt(ids, newQuery, contentType, content);
        }

        Attempt withBody(Map<String, ?> body) {
            return new Attempt(ids, query, "application/json", JSON.writeValueAsString(body));
        }

        Attempt withForm(String form) {
            return new Attempt(ids, query, FORM, form);
        }

        MockHttpServletRequestBuilder request(String address) {
            return request(address, UUID.randomUUID());
        }

        MockHttpServletRequestBuilder request(String address, UUID requestId) {
            String[] methodAndPath = address.split(" ");
            return MockMvcRequestBuilders
                .request(HttpMethod.valueOf(methodAndPath[0]), methodAndPath[1] + query, ids.toArray())
                .header("Idempotency-Key", requestId)
                .header("X-Content-Version", 1)
                .contentType(contentType)
                .content(content);
        }
    }

    private final class Owner {
        private final AccountBrowser browser = signedUp();
        private final UUID id = jdbc.queryForObject(
            "select id from users where username = ?",
            UUID.class,
            send("GET /api/v1/me", ids()).get("username").asString());
        private final String deck = newDeck();
        private final String ratedCard = newCard();
        private final String newCard = newCard();
        private final String deletedCard = newCard();
        private final UUID cardDeletion = UUID.randomUUID();
        private final String pausedDeck = newDeck();
        private final String deletedDeck = newDeck();
        private final UUID deckDeletion = UUID.randomUUID();
        private final UUID nextExam = newExam();
        private final UUID pastExam = newExam();
        private final UUID answeredExam = newExam();
        private final long savedReviewer = newSavedReviewer();
        private final long pausedReviewer = newSavedReviewer();
        private final JsonNode selectedReviewers = send(
            "GET /api/v1/me/saved-sets/actions",
            ids().withQuery("?ids=" + savedReviewer));
        private final String waitingAddress = PRIVATE_TEXT + "-new-" + id + "@example.com";
        private final String linkCode;

        Owner(AccountBrowser classmate) throws Exception {
            send("GET /api/v1/cards/due", ids());
            send("POST /api/v1/reviews/{cardId}", ids(ratedCard).withBody(rating("AGAIN", 0)));
            clock.startNextDayAtTenUtc();
            send("POST /api/v1/reviews/{cardId}", ids(ratedCard).withBody(rating("GOOD", 1)));
            send(
                "POST /api/v1/decks/{id}/cards/deletions",
                ids(deck).withBody(selectedCard(deletedCard)),
                cardDeletion);
            send("PUT /api/v1/decks/{id}/archive", ids(pausedDeck));
            send("POST /api/v1/decks/deletions", ids().withBody(selectedDeck("DELETE", deletedDeck)), deckDeletion);
            jdbc.update(
                "update exam_dates set exam_date = exam_date - 2 where user_id = ? and id in (?, ?)",
                id,
                pastExam,
                answeredExam);
            send("PUT /api/v1/me/exams/{id}/result", ids(answeredExam).withBody(Map.of("feel", "BADLY")));
            send("POST /api/v1/reviews/{cardId}", ids(cardOf(pausedReviewer)).withBody(rating("GOOD", 0)));
            send("PUT /api/v1/me/saved-sets/{id}/pause", ids(pausedReviewer));
            send("PUT /api/v1/me/study-settings", newCardLimit(20));
            jdbc.update(
                "update users set email = ?, email_verified_at = now() where id = ?",
                PRIVATE_TEXT + "-" + id + "@example.com",
                id);
            send("POST /api/v1/me/email", newAddress(waitingAddress));
            await().until(this::emailedCodeIsMarkedAsSent);
            clock.advance(Duration.ofSeconds(61));
            linkCode = send("PUT /api/v1/decks/{id}/link", ids(deck).withBody(Map.of("on", true, "showsTest", true)))
                .get("code")
                .asString();
            succeeded(
                classmate,
                ids(linkCode).withBody(Map.of("reason", "WRONG_ANSWERS"))
                    .request("POST /api/v1/deck-links/{code}/reports"));
        }

        long cardOf(long reviewer) {
            return jdbc.queryForObject("select id from cards where set_id = ?", Long.class, reviewer);
        }

        String emailedCode() {
            return inbox.awaitEmail(waitingAddress, 1).code();
        }

        private boolean emailedCodeIsMarkedAsSent() {
            return jdbc
                .queryForObject("select sent_at is not null from auth_challenges where user_id = ?", Boolean.class, id);
        }

        Map<String, ?> exam(String name, String covered) {
            LocalDate tomorrow = DailyReviewScheduler.studyDate(clock.instant()).plusDays(1);
            return Map.of("name", name, "date", tomorrow, "type", "EXAM", "covers", List.of(covered));
        }

        private String newDeck() throws Exception {
            return send("POST /api/v1/decks", ids().withBody(Map.of("title", PRIVATE_TEXT))).get("id").asString();
        }

        private String newCard() throws Exception {
            return send("POST /api/v1/decks/{id}/cards", ids(deck).withBody(card(PRIVATE_TEXT))).get("id").asString();
        }

        private UUID newExam() throws Exception {
            UUID exam = UUID.randomUUID();
            send("PUT /api/v1/me/exams/{id}", ids(exam).withBody(exam(PRIVATE_TEXT, "deck-" + deck)));
            return exam;
        }

        private long newSavedReviewer() throws Exception {
            long reviewer = jdbc.queryForObject(
                """
                    insert into sets(set_key, title, description, publisher_name, subject, save_allowed, created_at, updated_at)
                    values (gen_random_uuid(), ?, '', 'Revue', 'Biology', true, now(), now()) returning id
                    """,
                Long.class,
                PRIVATE_TEXT);
            jdbc.update("""
                insert into cards(set_id, content_key, position, question, answer, created_at, updated_at)
                values (?, gen_random_uuid(), 1, 'Question', 'Answer', now(), now())
                """, reviewer);
            send("POST /api/v1/sets/{id}/save", ids(reviewer));
            return reviewer;
        }

        private JsonNode send(String address, Attempt attempt) throws Exception {
            return send(address, attempt, UUID.randomUUID());
        }

        private JsonNode send(String address, Attempt attempt, UUID requestId) throws Exception {
            return JSON.readTree(succeeded(browser, attempt.request(address, requestId)).getContentAsString());
        }
    }
}
