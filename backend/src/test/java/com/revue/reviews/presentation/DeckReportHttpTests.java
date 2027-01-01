package com.revue.reviews.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountFixtures;
import com.revue.identity.EmailTestConfiguration;
import com.revue.identity.EmailTestConfiguration.AdjustableClock;
import com.revue.identity.FakeResend;
import com.revue.reviews.application.DeckCheckEmail;
import com.revue.reviews.application.DeckCheckService;
import com.revue.reviews.application.DeckReportStore;
import jakarta.servlet.http.Cookie;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;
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
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(properties = {"revue.content.publish=false", "revue.public-reviewers.copy-lifetime=PT1H",
    "revue.network-limits.mode=off", "revue.network-limits.address-header=X-Test-Address",
    "revue.site-url=https://revue.example", "revue.email.reply-to=" + DeckReportHttpTests.MAINTAINER})
@AutoConfigureMockMvc
@Import({TestcontainersConfiguration.class, EmailTestConfiguration.class})
@ExtendWith(OutputCaptureExtension.class)
class DeckReportHttpTests {
    static final String MAINTAINER = "maintainer@example.com";
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final Pattern CHECK_LINK = Pattern.compile("https://revue\\.example/check-deck#([\\w-]{43})");
    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private FakeResend resend;
    @Autowired
    private DeckCheckEmail email;
    @Autowired
    private DeckReportStore reports;
    @Autowired
    private DeckCheckService checks;
    @Autowired
    private PlatformTransactionManager transactions;
    @Autowired
    private AdjustableClock clock;
    private int emailsBefore;

    @BeforeEach
    void startWithNothingToCheck() {
        clock.startNextDayAtTenUtc();
        jdbc.update("delete from deck_reports");
        jdbc.update("delete from kept_off_links");
        jdbc.update("update deck_links set turned_on = false, paused_at = null");
        emailsBefore = resend.sentTo(MAINTAINER).size();
    }

    @Test
    void thirdPersonTurnsTheLinkOffUntilTheMaintainerDecides(CapturedOutput output) throws Exception {
        var ana = new Person();
        String deck = ana.deck("Cell Biology", 2);
        String code = ana.share(deck);
        var ben = new Person();

        ben.report(code, "INSULTS");
        ben.report(code, "INSULTS");
        guest("203.0.113.7").report(code, "NOT_THEIRS");
        assertThat(visit(code).getStatus()).isEqualTo(200);
        guest("203.0.113.8").report(code, "HARMFUL");

        var off = visit(code);
        assertThat(off.getStatus()).isEqualTo(404);
        assertThat(json(off).get("beingChecked").asBoolean()).isTrue();
        assertThat(ana.link(deck).get("blocked").asString()).isEqualTo("BEING_CHECKED");
        assertThat(ana.putLink(deck, true).getStatus()).isEqualTo(409);
        assertThat(ana.linkSign(deck)).isEqualTo("NEWS");
        jdbc.update("delete from deck_reports");
        assertThat(ana.putLink(deck, true).getStatus()).as("erased reports turn nothing on").isEqualTo(409);

        String secret = secrets(nextEmail()).getFirst();
        var checked = check(secret);
        assertThat(checked.get("link").asString()).isEqualTo("PAUSED");
        decide(secret, checked, true);

        assertThat(visit(code).getStatus()).isEqualTo(200);
        assertThat(ana.linkSign(deck)).isEqualTo("ON");
        assertThat(StructuredEvents.named(output, "deck.link_paused")).hasSize(1);
        assertThat(StructuredEvents.named(output, "deck.link_checked"))
            .extracting(event -> event.at("/state/to").asString())
            .containsExactly("left_on");
        assertThat(output.getAll()).doesNotContain(secret, code, "203.0.113.7", "Cell Biology");
    }

    @Test
    void linkThatItsSenderTurnedOffDuringTheCheckStaysOffAfterIt() throws Exception {
        var ana = new Person();
        String deck = ana.deck("Cell Biology", 1);
        String code = ana.share(deck);
        turnOff(code);

        assertThat(ana.putLink(deck, false).getStatus()).isEqualTo(200);
        String secret = secrets(nextEmail()).getFirst();
        decide(secret, check(secret), true);

        assertThat(visit(code).getStatus()).isEqualTo(404);
        ana.share(deck);
        assertThat(visit(code).getStatus()).isEqualTo(200);
    }

    @Test
    void emailGoesOutOnceAdayAndRightAfterTheFirstPause() throws Exception {
        var ana = new Person();
        String first = ana.share(ana.deck("First <deck>", 1));
        final String second = ana.share(ana.deck("Second deck", 1));

        turnOff(first);
        var sent = nextEmail();
        assertThat(sent.text())
            .contains("First <deck>", "3 people reported it, so its link is off until you check it.");
        assertThat(sent.html()).contains("First &lt;deck&gt;").doesNotContain("First <deck>");
        turnOff(second);
        email.sendIfDue();
        assertThat(newEmails()).isOne();

        clock.startNextDayAtTenUtc();
        email.sendIfDue();
        assertThat(newEmails()).isEqualTo(2);
        assertThat(secrets(nextEmail(2))).hasSize(2);
    }

    @Test
    void emailThatWasRefusedIsTriedAgainTheSameDay() throws Exception {
        var ana = new Person();
        String code = ana.share(ana.deck("Cell Biology", 1));
        guest("203.0.113.7").report(code, "FAKE");
        resend.replyNext(FakeResend.status(422, "{}"));

        email.sendIfDue();
        email.sendIfDue();
        email.sendIfDue();

        assertThat(newEmails()).as("one refused and one accepted").isEqualTo(2);
    }

    @Test
    void firstReportOfSomethingHarmfulIsInTheNextEmailButOthersWait() throws Exception {
        var ana = new Person();
        String fake = ana.share(ana.deck("Fake news", 1));
        String copied = ana.share(ana.deck("From a book", 1));
        String wrong = ana.share(ana.deck("Wrong answers", 1));
        guest("203.0.113.7").report(fake, "FAKE");
        guest("203.0.113.7").report(copied, "NOT_THEIRS");
        guest("203.0.113.7").report(wrong, "WRONG_ANSWERS");

        email.sendIfDue();

        assertThat(nextEmail().text())
            .contains("Fake news", "One person reported that it is fake news or a scam. Its link is still on.")
            .doesNotContain("From a book", "Wrong answers");
    }

    @Test
    void laterGuestOnTheSameNetworkCannotHideAmoreUrgentReport() throws Exception {
        var ana = new Person();
        String deck = ana.deck("Cell Biology", 1);
        String code = ana.share(deck);

        guest("203.0.113.7").report(code, "INSULTS");
        guest("203.0.113.7").report(code, "NOT_THEIRS");
        guest("203.0.113.7").report(code, "WRONG_ANSWERS");
        assertThat(reasons(deck)).containsExactly("INSULTS");

        guest("2001:db8:1:2::1").report(code, "WRONG_ANSWERS");
        guest("2001:db8:1:2::2").report(code, "FAKE");
        assertThat(reasons(deck)).containsExactlyInAnyOrder("INSULTS", "FAKE");
    }

    @Test
    void guestsWithoutAreadableAddressCountAsOnePerson() throws Exception {
        var ana = new Person();
        String deck = ana.deck("Cell Biology", 1);
        String code = ana.share(deck);

        for (int times = 0; times < 3; times++) {
            guest("not an address").report(code, "INSULTS");
        }

        assertThat(reasons(deck)).containsExactly("INSULTS");
        assertThat(visit(code).getStatus()).isEqualTo(200);
    }

    @Test
    void sameNetworkHasAnotherNameOnEachDeckAndItsAddressIsNotSaved() throws Exception {
        var ana = new Person();
        guest("203.0.113.7").report(ana.share(ana.deck("First", 1)), "FAKE");
        guest("203.0.113.7").report(ana.share(ana.deck("Second", 1)), "FAKE");

        List<String> networks = jdbc.queryForList("select reporter_network from deck_reports", String.class);

        assertThat(networks).hasSize(2).doesNotHaveDuplicates().allMatch(name -> name.matches("[0-9a-f]{64}"));
    }

    @Test
    void wrongAnswersReachOnlyTheSenderUntilTheCardsChange() throws Exception {
        var ana = new Person();
        String deck = ana.deck("Cell Biology", 1);
        String code = ana.share(deck);
        for (int person = 1; person <= 4; person++) {
            guest("203.0.113." + person).report(code, "WRONG_ANSWERS");
        }

        assertThat(visit(code).getStatus()).isEqualTo(200);
        assertThat(ana.link(deck).get("wrongAnswerReports").asInt()).isEqualTo(4);
        assertThat(ana.linkSign(deck)).isEqualTo("NEWS");
        assertThat(ana.send(post("/api/v1/decks/" + deck + "/link/reports/seen")).getStatus()).isEqualTo(204);
        assertThat(ana.linkSign(deck)).isEqualTo("ON");
        assertThat(ana.link(deck).get("wrongAnswerReports").asInt()).isEqualTo(4);
        guest("203.0.113.1").report(code, "WRONG_ANSWERS");
        assertThat(ana.linkSign(deck)).as("the same report again is no news").isEqualTo("ON");

        ana.addCard(deck, "One more");

        assertThat(ana.link(deck).get("wrongAnswerReports").asInt()).isZero();
        email.sendIfDue();
        assertThat(newEmails()).isZero();
    }

    @Test
    void onlyTheOwnerMarksWrongAnswersAsSeenAndNobodyReportsTheirOwnDeck() throws Exception {
        var ana = new Person();
        String deck = ana.deck("Cell Biology", 1);
        String code = ana.share(deck);
        guest("203.0.113.7").report(code, "WRONG_ANSWERS");

        new Person().send(post("/api/v1/decks/" + deck + "/link/reports/seen"));

        assertThat(ana.linkSign(deck)).isEqualTo("NEWS");
        assertThat(ana.tryReport(code, "INSULTS").getStatus()).isEqualTo(422);
        assertThat(guest("203.0.113.7").tryReport("zzzzzzzz", "INSULTS").getStatus()).isEqualTo(404);
        assertThat(guest("203.0.113.7").tryReport(code, null).getStatus()).isEqualTo(422);
    }

    @Test
    void checkedDeckStaysOnThroughMoreReportsUntilItChanges() throws Exception {
        var ana = new Person();
        String deck = ana.deck("Cell Biology", 1);
        String code = ana.share(deck);
        turnOff(code);
        String secret = secrets(nextEmail()).getFirst();
        decide(secret, check(secret), true);

        turnOff(code);
        assertThat(visit(code).getStatus()).isEqualTo(200);
        assertThat(reasons(deck)).isEmpty();
        assertThat(check(secret).get("leftOn").asBoolean()).isTrue();

        ana.addCard(deck, "An insult");
        turnOff(code);
        assertThat(visit(code).getStatus()).isEqualTo(404);
    }

    @Test
    void nothingIsDecidedAboutCardsThatTheMaintainerDidNotSee() throws Exception {
        var ana = new Person();
        String deck = ana.deck("Cell Biology", 1);
        String code = ana.share(deck);
        turnOff(code);
        String secret = secrets(nextEmail()).getFirst();
        var seen = check(secret);
        assertThat(seen.get("changedAfterReports").asBoolean()).isFalse();

        ana.addCard(deck, "Added meanwhile");

        assertThat(tryDecide(secret, seen, true).getStatus()).isEqualTo(409);
        assertThat(visit(code).getStatus()).isEqualTo(404);
        var now = check(secret);
        assertThat(now.get("changedAfterReports").asBoolean()).isTrue();
        assertThat(now.at("/cards").findValuesAsString("question")).containsExactly("Question 1", "Added meanwhile");
    }

    @Test
    void keepingAdeckOffAlsoTurnsOffItsCopiesEvenPastAnErasedOne() throws Exception {
        var ana = new Person();
        String deck = ana.deck("Cell Biology", 1);
        String code = ana.share(deck);
        var ben = new Person();
        String copy = ben.copy(code);
        String copyCode = ben.share(copy);
        var carla = new Person();
        String secondCopy = carla.copy(copyCode);
        final String secondCopyCode = carla.share(secondCopy);
        jdbc.update("delete from schedules where card_id in (select id from cards where deck_id = ?)", id(copy));
        jdbc.update("delete from cards where deck_id = ?", id(copy));
        jdbc.update("delete from decks where id = ?", id(copy));
        turnOff(code);
        String secret = secrets(nextEmail()).getFirst();

        assertThat(decide(secret, check(secret), false).get("link").asString()).isEqualTo("KEPT_OFF");

        assertThat(json(visit(code)).get("beingChecked").asBoolean()).isFalse();
        assertThat(visit(secondCopyCode).getStatus()).isEqualTo(404);
        assertThat(carla.link(secondCopy).get("blocked").asString()).isEqualTo("ORIGINAL_KEPT_OFF");
        assertThat(carla.putLink(secondCopy, true).getStatus()).isEqualTo(409);
        assertThat(ana.link(deck).get("blocked").asString()).isEqualTo("KEPT_OFF");

        decide(secret, check(secret), true);

        assertThat(visit(code).getStatus()).isEqualTo(200);
        assertThat(visit(secondCopyCode).getStatus()).isEqualTo(200);
    }

    @Test
    void copyKeptOffByItsOwnCheckStaysOffWhenTheOriginalComesBack() throws Exception {
        var ana = new Person();
        String code = ana.share(ana.deck("Cell Biology", 1));
        var ben = new Person();
        final String copyCode = ben.share(ben.copy(code));
        turnOff(copyCode);
        var bothDecks = nextEmail();
        assertThat(bothDecks.text()).contains("Another deck in this email was copied from it.");
        String copySecret = secrets(bothDecks).getFirst();
        final String originalSecret = secrets(bothDecks).getLast();
        assertThat(check(copySecret).at("/source/sharer").asString()).isEqualTo(ana.username);

        decide(copySecret, check(copySecret), false);
        assertThat(visit(code).getStatus()).isEqualTo(200);
        decide(originalSecret, check(originalSecret), false);
        decide(originalSecret, check(originalSecret), true);

        assertThat(visit(code).getStatus()).isEqualTo(200);
        assertThat(visit(copyCode).getStatus()).isEqualTo(404);
    }

    @Test
    void studentWithTwoDecksKeptOffCannotTurnOnLinksAnyMore() throws Exception {
        var ana = new Person();
        String secret = "";
        for (String title : List.of("First", "Second")) {
            String deck = ana.deck(title, 1);
            turnOff(ana.share(deck));
            secret = secrets(nextEmail()).getFirst();
            assertThat(check(secret).get("endsSharing").asBoolean()).isEqualTo(title.equals("Second"));
            decide(secret, check(secret), false);
            emailsBefore = resend.sentTo(MAINTAINER).size();
            clock.startNextDayAtTenUtc();
            ana.signInAgain();
        }
        String third = ana.deck("Third", 1);

        assertThat(ana.link(third).get("blocked").asString()).isEqualTo("SHARING_ENDED");
        assertThat(ana.putLink(third, true).getStatus()).isEqualTo(409);

        decide(secret, check(secret), true);
        assertThat(ana.putLink(third, true).getStatus()).isEqualTo(200);
    }

    @Test
    void savedCopiesKeepAreportedDeckCheckableAfterItIsDeleted() throws Exception {
        var ana = new Person();
        String deck = ana.deck("Cell Biology", 1);
        String code = ana.share(deck);
        var ben = new Person();
        final String copyCode = ben.share(ben.copy(code));
        guest("203.0.113.7").report(code, "INSULTS");
        var deleted = ana.send(delete("/api/v1/decks/" + deck).header("Idempotency-Key", UUID.randomUUID().toString()));
        assertThat(deleted.getStatus()).isBetween(200, 299);

        email.sendIfDue();

        String secret = secrets(nextEmail()).getFirst();
        decide(secret, check(secret), false);
        assertThat(visit(copyCode).getStatus()).isEqualTo(404);
    }

    @Test
    void deckThatSpreadsIsCheckedAtOneHundredCopiesAndAgainAtTwoHundred() throws Exception {
        var ana = new Person();
        String deck = ana.deck("Anatomy finals", 1);
        ana.share(deck);
        addCopies(deck, 99);
        email.sendIfDue();
        assertThat(newEmails()).isZero();

        addCopies(deck, 1);
        email.sendIfDue();
        var sent = nextEmail();
        assertThat(sent.text()).contains("100 students saved it. Its link is still on.");
        String secret = secrets(sent).getFirst();
        decide(secret, check(secret), true);

        clock.startNextDayAtTenUtc();
        addCopies(deck, 99);
        email.sendIfDue();
        assertThat(newEmails()).isOne();
        addCopies(deck, 1);
        email.sendIfDue();
        assertThat(newEmails()).isEqualTo(2);

        String nextSecret = secrets(nextEmail(2)).getFirst();
        var checkedAgain = check(nextSecret);
        assertThat(checkedAgain.get("leftOn").asBoolean()).as("200 copies ask for another check").isFalse();
        decide(nextSecret, checkedAgain, true);
        assertThat(check(nextSecret).get("leftOn").asBoolean()).isTrue();
        clock.startNextDayAtTenUtc();
        email.sendIfDue();
        assertThat(newEmails()).isEqualTo(2);
    }

    @Test
    void checkedDeckThatWasReportedWhileItWasChangedCanBeLeftOnAgain() throws Exception {
        var ana = new Person();
        String deck = ana.deck("Cell Biology", 1);
        String code = ana.share(deck);
        turnOff(code);
        String secret = secrets(nextEmail()).getFirst();
        decide(secret, check(secret), true);
        ana.addCard(deck, "An insult");
        guest("203.0.113.7").report(code, "INSULTS");
        jdbc.update("delete from cards where deck_id = ? and question = 'An insult'", id(deck));

        var checked = check(secret);
        assertThat(checked.get("leftOn").asBoolean()).isFalse();
        decide(secret, checked, true);

        assertThat(reasons(deck)).isEmpty();
        assertThat(check(secret).get("leftOn").asBoolean()).isTrue();
    }

    @Test
    void reportThatWaitedForTheDecisionIsNotSavedAgainstTheCheckedCards() throws Exception {
        var ana = new Person();
        String deck = ana.deck("Cell Biology", 1);
        String code = ana.share(deck);
        guest("203.0.113.7").report(code, "FAKE");
        email.sendIfDue();
        String secret = secrets(nextEmail()).getFirst();
        String version = check(secret).get("version").asString();
        var late = guest("203.0.113.8");

        try (var threads = Executors.newSingleThreadExecutor()) {
            var waiting = new TransactionTemplate(transactions).execute(_ -> {
                checks.decide(new DeckCheckService.Decision(secret, version, true));
                var report = threads.submit(() -> late.tryReport(code, "INSULTS").getStatus());
                await().atMost(Duration.ofSeconds(10)).until(this::someoneWaitsForArow);
                return report;
            });
            assertThat(waiting.get()).isEqualTo(204);
        }

        assertThat(reasons(deck)).isEmpty();
    }

    private boolean someoneWaitsForArow() {
        return jdbc.queryForObject(
            "select count(*) from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
            Long.class) > 0;
    }

    @Test
    void checkLinkEndsAfterFourteenDays() throws Exception {
        var ana = new Person();
        turnOff(ana.share(ana.deck("Cell Biology", 1)));
        String secret = secrets(nextEmail()).getFirst();

        clock.advance(Duration.ofDays(14).minusMinutes(1));
        assertThat(tryCheck(secret).getStatus()).isEqualTo(200);
        clock.advance(Duration.ofMinutes(1));

        assertThat(tryCheck(secret).getStatus()).isEqualTo(404);
        assertThat(tryCheck("made-up").getStatus()).isEqualTo(404);
        assertThat(jdbc.queryForList("select secret_hash from deck_checks", String.class)).doesNotContain(secret);
    }

    @Test
    void reportsAreErasedAfterNinetyDays() throws Exception {
        var ana = new Person();
        String deck = ana.deck("Cell Biology", 1);
        guest("203.0.113.7").report(ana.share(deck), "FAKE");
        Instant reported = clock.instant();

        reports.eraseBefore(reported);
        assertThat(reasons(deck)).containsExactly("FAKE");
        reports.eraseBefore(reported.plusSeconds(1));

        assertThat(reasons(deck)).isEmpty();
    }

    @Test
    void reportsAtTheSameMomentPauseTheLinkOnce(CapturedOutput output) throws Exception {
        var ana = new Person();
        String code = ana.share(ana.deck("Cell Biology", 1));
        var reporters = new ArrayList<Callable<Integer>>();
        for (int person = 1; person <= 6; person++) {
            var reporter = guest("198.51.100." + person);
            reporters.add(() -> reporter.tryReport(code, "INSULTS").getStatus());
        }

        try (var threads = Executors.newFixedThreadPool(reporters.size())) {
            for (var answer : threads.invokeAll(reporters)) {
                assertThat(answer.get()).isIn(204, 404);
            }
        }

        assertThat(visit(code).getStatus()).isEqualTo(404);
        assertThat(StructuredEvents.named(output, "deck.link_paused")).hasSize(1);
        nextEmail();
    }

    @Test
    void nameWithAnInsultKeepsTheLinkOffAndCannotBeAddedLater() throws Exception {
        var ana = new Person();
        String deck = ana.deck("Bobo ang prof", 1);
        var refused = ana.putLink(deck, true);
        assertThat(refused.getStatus()).isEqualTo(409);
        assertThat(json(refused).get("reason").asString()).isEqualTo("NAME_NOT_SHAREABLE");
        assertThat(json(refused).get("blockedWord").asString()).isEqualTo("Bobo");
        assertThat(ana.link(deck).get("blockedWord").asString()).isEqualTo("Bobo");

        ana.rename(deck, "Chemistry", 200);
        ana.share(deck);
        ana.rename(deck, "Gago ang prof", 409);
        ana.putLink(deck, false);
        ana.rename(deck, "Gago ang prof", 200);
    }

    private void addCopies(String deck, int count) {
        jdbc.update(
            """
                with students as (
                    insert into users (id, username, password_hash, created_at)
                    select gen_random_uuid(), 'c' || substr(md5(random()::text), 1, 20), 'none', now() from generate_series(1, ?)
                    returning id
                )
                insert into decks (owner_id, title, copied_deck_id, original_deck_id, created_at, updated_at)
                select id, 'Copy', ?, ?, now(), now() from students
                """,
            count,
            id(deck),
            id(deck));
    }

    private void turnOff(String code) throws Exception {
        for (int person = 1; person <= 3; person++) {
            guest("198.51.100." + person).report(code, "INSULTS");
        }
    }

    private List<String> reasons(String deck) {
        return jdbc.queryForList("select reason from deck_reports where deck_id = ?", String.class, id(deck));
    }

    private int newEmails() {
        return resend.sentTo(MAINTAINER).size() - emailsBefore;
    }

    private FakeResend.Request nextEmail() {
        return nextEmail(1);
    }

    private FakeResend.Request nextEmail(int count) {
        await().atMost(Duration.ofSeconds(10)).until(() -> newEmails() >= count);
        return resend.sentTo(MAINTAINER).getLast();
    }

    private static List<String> secrets(FakeResend.Request sent) {
        return CHECK_LINK.matcher(sent.text()).results().map(found -> found.group(1)).toList();
    }

    private JsonNode check(String secret) throws Exception {
        var answer = tryCheck(secret);
        assertThat(answer.getStatus()).isEqualTo(200);
        assertThat(answer.getHeader("Cache-Control")).isEqualTo("no-store");
        return json(answer);
    }

    private MockHttpServletResponse tryCheck(String secret) throws Exception {
        return guest("192.0.2.1").send(post("/api/v1/deck-check"), Map.of("secret", secret));
    }

    private JsonNode decide(String secret, JsonNode seen, boolean on) throws Exception {
        var answer = tryDecide(secret, seen, on);
        assertThat(answer.getStatus()).isEqualTo(200);
        return json(answer);
    }

    private MockHttpServletResponse tryDecide(String secret, JsonNode seen, boolean on) throws Exception {
        var decision = Map.of("secret", secret, "version", seen.get("version").asString(), "on", on);
        return guest("192.0.2.1").send(post("/api/v1/deck-check/decision"), decision);
    }

    private MockHttpServletResponse visit(String code) throws Exception {
        return mvc.perform(get("/api/v1/shared-decks/" + code)).andReturn().getResponse();
    }

    private Person guest(String address) throws Exception {
        return new Person(address);
    }

    private static JsonNode json(MockHttpServletResponse response) throws Exception {
        return JSON.readTree(response.getContentAsString());
    }

    private static long id(String deck) {
        return Long.parseLong(deck);
    }

    /** A browser of its own: signed in, or a guest at an address. */
    private final class Person {
        private final Map<String, Cookie> cookies = new ConcurrentHashMap<>();
        private final String username = UUID.randomUUID().toString().replace("-", "");
        private final String address;

        Person() throws Exception {
            address = null;
            send(get("/api/v1/auth/csrf"));
            assertThat(send(AccountFixtures.verifyInvite()).getStatus()).isEqualTo(204);
            sendForm("/api/v1/auth/register");
        }

        Person(String address) throws Exception {
            this.address = address;
            send(get("/api/v1/auth/csrf"));
        }

        void signInAgain() throws Exception {
            cookies.clear();
            send(get("/api/v1/auth/csrf"));
            sendForm("/api/v1/auth/login");
        }

        private void sendForm(String path) throws Exception {
            var answer = send(
                post(path).contentType("application/x-www-form-urlencoded")
                    .param("username", username)
                    .param("password", AccountFixtures.PASSWORD));
            assertThat(answer.getStatus()).as(answer.getContentAsString()).isEqualTo(200);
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
                Map.of("question", question, "answer", "Answer"));
            assertThat(added.getStatus()).isEqualTo(201);
        }

        void rename(String deck, String title, int expectedStatus) throws Exception {
            assertThat(send(patch("/api/v1/decks/" + deck), Map.of("title", title)).getStatus())
                .isEqualTo(expectedStatus);
        }

        String share(String deck) throws Exception {
            var saved = putLink(deck, true);
            assertThat(saved.getStatus()).as(saved.getContentAsString()).isEqualTo(200);
            return json(saved).get("code").asString();
        }

        MockHttpServletResponse putLink(String deck, boolean on) throws Exception {
            return send(put("/api/v1/decks/" + deck + "/link"), Map.of("on", on, "showsTest", true));
        }

        JsonNode link(String deck) throws Exception {
            return json(send(get("/api/v1/decks/" + deck + "/link")));
        }

        String linkSign(String deck) throws Exception {
            return json(send(get("/api/v1/decks/" + deck + "/cards"))).get("linkSign").asString();
        }

        String copy(String code) throws Exception {
            var saved = send(post("/api/v1/deck-links/" + code + "/copy"));
            assertThat(saved.getStatus()).as(saved.getContentAsString()).isEqualTo(201);
            return json(saved).get("id").asString();
        }

        void report(String code, String reason) throws Exception {
            assertThat(tryReport(code, reason).getStatus()).isEqualTo(204);
        }

        MockHttpServletResponse tryReport(String code, String reason) throws Exception {
            String path = address == null ? "/api/v1/deck-links/" : "/api/v1/shared-decks/";
            return send(post(path + code + "/reports"), reason == null ? Map.of() : Map.of("reason", reason));
        }

        MockHttpServletResponse send(MockHttpServletRequestBuilder request, Map<String, ?> body) throws Exception {
            return send(request.contentType("application/json").content(JSON.writeValueAsString(body)));
        }

        MockHttpServletResponse send(MockHttpServletRequestBuilder request) throws Exception {
            if (address != null) {
                request.header("X-Test-Address", address);
            }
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
