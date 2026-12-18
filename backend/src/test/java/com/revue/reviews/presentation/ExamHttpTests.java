package com.revue.reviews.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountFixtures;
import com.revue.reviews.application.ExamService;
import com.revue.reviews.infrastructure.persistence.ExpiredDeckCleanup;
import jakarta.servlet.http.Cookie;
import java.time.Clock;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.IntStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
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
@ExtendWith(OutputCaptureExtension.class)
class ExamHttpTests {
    private static final String EXAMS = "/api/v1/me/exams";
    private static final String TODAY = "2026-12-16";
    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    ExpiredDeckCleanup deckCleanup;
    @MockitoBean
    Clock clock;
    private final JsonMapper json = JsonMapper.builder().build();
    private final AtomicReference<Instant> now = new AtomicReference<>();

    @BeforeEach
    void setTime() {
        now.set(Instant.parse("2026-12-16T04:00:00Z"));
        when(clock.instant()).thenAnswer(_ -> now.get());
    }

    @Test
    void savingChangingAndRemovingAnExamLeavesEverySchedule() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 2);
        final String reviewer = learner.savedReviewer(1);
        learner.rate(learner.cards(deck).getFirst());
        var schedules = learner.schedules();
        assertThat(schedules).hasSize(3);

        UUID exam = UUID.randomUUID();
        var created = learner.save(exam, "Biology midterm", "2026-12-21", "EXAM", deck);
        assertThat(created.at("/exams/0/id").asString()).isEqualTo(exam.toString());
        assertThat(created.at("/exams/0/daysLeft").asInt()).isEqualTo(5);
        assertThat(created.at("/exams/0/covers")).hasToString("[\"" + deck + "\"]");
        assertThat(learner.schedules()).isEqualTo(schedules);

        var changed = learner.save(exam, "Biology quiz", "2026-12-18", "QUIZ", reviewer, deck);
        assertThat(changed.at("/exams/0/name").asString()).isEqualTo("Biology quiz");
        assertThat(changed.at("/exams/0/type").asString()).isEqualTo("QUIZ");
        assertThat(changed.at("/exams/0/daysLeft").asInt()).isEqualTo(2);
        assertThat(changed.at("/exams/0/covers")).hasToString("[\"" + deck + "\",\"" + reviewer + "\"]");
        assertThat(learner.exams()).isEqualTo(changed);
        assertThat(learner.schedules()).isEqualTo(schedules);

        assertThat(body(learner.send(delete(EXAMS + "/" + exam))).get("exams").isEmpty()).isTrue();
        assertThat(learner.send(delete(EXAMS + "/" + exam)).getResponse().getStatus()).isEqualTo(200);
        assertThat(learner.schedules()).isEqualTo(schedules);
    }

    @Test
    void logsSaveChangeAndRemoveWithoutTheExamName(CapturedOutput output) throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 1);
        final String reviewer = learner.savedReviewer(1);
        UUID exam = UUID.randomUUID();
        learner.save(exam, "Biology midterm", "2026-12-21", "EXAM", deck);
        learner.save(exam, "Biology quiz", "2026-12-18", "QUIZ", reviewer, deck);
        learner.send(delete(EXAMS + "/" + exam));
        learner.send(delete(EXAMS + "/" + exam));

        assertThat(StructuredEvents.named(output, "exam.created")).singleElement().satisfies(event -> {
            assertThat(event.at("/entity/id").asString()).isEqualTo(exam.toString());
            assertThat(event.at("/actor/id").asString()).isEqualTo(learner.id.toString());
            assertThat(event.at("/state/from").asString()).isEqualTo("absent");
            assertThat(event.at("/state/to").asString()).isEqualTo("present");
        });
        assertThat(StructuredEvents.named(output, "exam.changed")).singleElement()
            .satisfies(
                event -> assertThat(event.at("/exam/changed_fields"))
                    .hasToString("[\"name\",\"date\",\"type\",\"decks\"]"));
        assertThat(StructuredEvents.named(output, "exam.removed")).hasSize(1);
        assertThat(output.getAll()).doesNotContain("Biology midterm", "Biology quiz");
    }

    @Test
    void exactRetryLeavesOneExamAndLogsOneSave(CapturedOutput output) throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 1);
        UUID exam = UUID.randomUUID();
        var first = learner.save(exam, "Biology midterm", "2026-12-21", "EXAM", deck);
        assertThat(learner.save(exam, " Biology midterm ", "2026-12-21", "EXAM", deck)).isEqualTo(first);
        assertThat(StructuredEvents.named(output, "exam.created")).hasSize(1);
        assertThat(StructuredEvents.named(output, "exam.changed")).isEmpty();
    }

    @Test
    void learnersCannotReadChangeOrCoverEachOthersWork(CapturedOutput output) throws Exception {
        var owner = new Learner();
        var other = new Learner();
        String ownerDeck = owner.deck("Private deck", 1);
        final String ownerReviewer = owner.savedReviewer(1);
        final String otherDeck = other.deck("Cell Biology", 1);
        UUID exam = UUID.randomUUID();
        final var saved = owner.save(exam, "Owner midterm", "2026-12-21", "EXAM", ownerDeck);

        assertThat(mvc.perform(get(EXAMS)).andReturn().getResponse().getStatus()).isEqualTo(401);
        assertThat(
            mvc.perform(draft(exam, "Forged", "2026-12-21", "EXAM", ownerDeck).cookie(owner.session))
                .andReturn()
                .getResponse()
                .getStatus())
            .isEqualTo(403);
        assertThat(other.exams().get("exams").isEmpty()).isTrue();
        for (String unavailable : List.of(ownerDeck, ownerReviewer, "deck-0", "deck-99999999999999999999", "x")) {
            assertRefused(
                other.send(draft(UUID.randomUUID(), "Mine", "2026-12-21", "EXAM", otherDeck, unavailable)),
                409,
                "DECK_UNAVAILABLE");
        }
        assertThat(other.exams().get("exams").isEmpty()).isTrue();

        other.save(exam, "Same ID", "2026-12-22", "QUIZ", otherDeck);
        assertThat(owner.exams()).isEqualTo(saved);
        other.send(delete(EXAMS + "/" + exam));
        assertThat(owner.exams()).isEqualTo(saved);
        assertThat(StructuredEvents.named(output, "exam.created")).hasSize(2);
    }

    @Test
    void refusesAnIncompleteExamAndDatesOutsideTheNextYear() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 1);
        UUID exam = UUID.randomUUID();
        assertRefused(learner.send(draft(exam, "  ", TODAY, "EXAM", deck)), 422, "INVALID_EXAM");
        assertRefused(learner.send(draft(exam, "W".repeat(61), TODAY, "EXAM", deck)), 422, "INVALID_EXAM");
        assertRefused(learner.send(draft(exam, "Midterm", TODAY, "EXAM")), 422, "INVALID_EXAM");
        assertRefused(learner.send(draft(exam, "Midterm", TODAY, "EXAM", deck, deck)), 422, "INVALID_EXAM");
        assertRefused(learner.send(draft(exam, "Midterm", TODAY, null, deck)), 422, "INVALID_EXAM");
        assertRefused(learner.send(draft(exam, "Midterm", null, "EXAM", deck)), 422, "INVALID_EXAM");
        assertRefused(learner.send(draft(exam, "Midterm", "2026-12-15", "EXAM", deck)), 422, "INVALID_DATE");
        assertRefused(learner.send(draft(exam, "Midterm", "2027-12-17", "EXAM", deck)), 422, "INVALID_DATE");
        assertThat(learner.send(draft(exam, "Midterm", TODAY, "FINAL", deck)).getResponse().getStatus()).isEqualTo(400);
        var none = learner.exams();
        assertThat(none.get("exams").isEmpty()).isTrue();
        assertThat(none.get("today").asString()).isEqualTo(TODAY);
        assertThat(none.get("latestDate").asString()).isEqualTo("2027-12-16");

        learner.save(UUID.randomUUID(), "W".repeat(60), "2027-12-16", "EXAM", deck);
        learner.save(exam, "Midterm", TODAY, "EXAM", deck);
        now.set(Instant.parse("2026-12-20T04:00:00Z"));
        var renamed = learner.save(exam, "Biology midterm", TODAY, "EXAM", deck);
        assertThat(renamed.at("/exams/0/name").asString()).isEqualTo("Biology midterm");
        assertThat(renamed.at("/exams/0/daysLeft").asInt()).isEqualTo(-4);
        assertRefused(learner.send(draft(exam, "Midterm", "2026-12-17", "EXAM", deck)), 422, "INVALID_DATE");
    }

    @Test
    void sameDayExamsComeBeforeQuizzesThenInTheOrderAdded() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 1);
        learner.save(UUID.randomUUID(), "First quiz", "2026-12-18", "QUIZ", deck);
        learner.save(UUID.randomUUID(), "Second quiz", "2026-12-18", "QUIZ", deck);
        learner.save(UUID.randomUUID(), "Same-day exam", "2026-12-18", "EXAM", deck);
        learner.save(UUID.randomUUID(), "Later exam", "2026-12-19", "EXAM", deck);
        learner.save(UUID.randomUUID(), "Earlier quiz", "2026-12-17", "QUIZ", deck);
        assertThat(learner.exams().get("exams").findValuesAsString("name"))
            .containsExactly("Earlier quiz", "Same-day exam", "First quiz", "Second quiz", "Later exam");
    }

    @Test
    void stopsAtTheExamLimitButStillSavesChanges() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 1);
        jdbc.update("""
            insert into exam_dates(user_id, id, name, exam_date, exam_type, created_at, updated_at)
            select ?, gen_random_uuid(), 'Old quiz', date '2026-11-01', 'QUIZ', now(), now() from generate_series(1, ?)
            """, learner.id, ExamService.MAX_EXAMS_PER_LEARNER - 1);
        UUID last = UUID.randomUUID();
        learner.save(last, "Midterm", "2026-12-21", "EXAM", deck);
        assertRefused(
            learner.send(draft(UUID.randomUUID(), "One more", "2026-12-21", "EXAM", deck)),
            409,
            "EXAM_LIMIT");
        assertThat(learner.save(last, "Final", "2026-12-21", "EXAM", deck).get("exams")).hasSize(100);
    }

    @Test
    void theCountdownTurnsAtManilaMidnightAndMovesToTheNextExam() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 12);
        UUID later = UUID.randomUUID();
        UUID nearer = UUID.randomUUID();
        learner.save(later, "Final", "2026-12-20", "EXAM", deck);
        learner.save(nearer, "Quiz", "2026-12-18", "QUIZ", deck);
        learner.rate(learner.cards(deck).getFirst());

        now.set(Instant.parse("2026-12-16T15:59:59Z"));
        assertNearest(learner, nearer, 2, "{\"waiting\":11,\"startable\":19,\"dailyLimit\":10}", "null");
        now.set(Instant.parse("2026-12-16T16:00:00Z"));
        assertNearest(
            learner,
            nearer,
            1,
            "{\"waiting\":11,\"startable\":10,\"dailyLimit\":10}",
            "{\"cards\":1,\"days\":1}");
        assertThat(learner.exams().at("/nextStartDay/date").asString()).isEqualTo("2026-12-18");
        now.set(Instant.parse("2026-12-17T16:00:00Z"));
        assertNearest(learner, nearer, 0, "null", "{\"cards\":1,\"days\":1}");
        assertThat(learner.exams().get("nextStartDay"))
            .hasToString("{\"date\":\"2026-12-20\",\"newCards\":{\"waiting\":11,\"startable\":20,\"dailyLimit\":10}}");
        now.set(Instant.parse("2026-12-18T16:00:00Z"));
        assertNearest(
            learner,
            later,
            1,
            "{\"waiting\":11,\"startable\":10,\"dailyLimit\":10}",
            "{\"cards\":1,\"days\":1}");
        now.set(Instant.parse("2026-12-19T16:00:00Z"));
        assertThat(learner.exams().get("nextStartDay").isNull()).isTrue();
        now.set(Instant.parse("2026-12-20T16:00:00Z"));
        assertThat(learner.exams().get("nearest").isNull()).isTrue();
        assertThat(learner.exams().get("exams")).hasSize(2);
    }

    private void assertNearest(Learner learner, UUID exam, int daysLeft, String newCards, String studyDone)
        throws Exception {
        var exams = learner.exams();
        var saved = exams.get("exams")
            .valueStream()
            .filter(candidate -> candidate.get("id").asString().equals(exam.toString()))
            .findFirst()
            .orElseThrow();
        assertThat(saved.get("daysLeft").asInt()).isEqualTo(daysLeft);
        assertThat(exams.at("/nearest/date")).isEqualTo(saved.get("date"));
        assertThat(exams.at("/nearest/newCards")).hasToString(newCards);
        assertThat(exams.at("/nearest/studyDone")).hasToString(studyDone);
    }

    @ParameterizedTest
    @CsvSource({"10, 27", "20, 57"})
    void theNewCardPaceUsesTheDailyLimitAndWhatIsLeftOfToday(int limit, int startable) throws Exception {
        var learner = new Learner();
        String covered = learner.deck("Cell Biology", 30);
        final String outside = learner.deck("Chemistry", 2);
        learner.send(
            put("/api/v1/me/study-settings").contentType("application/json")
                .content("{\"dailyNewCardLimit\":" + limit + "}"));
        learner.save(UUID.randomUUID(), "Midterm", "2026-12-19", "EXAM", covered);

        learner.rate(learner.cards(covered).getFirst());
        for (long card : learner.cards(outside)) {
            learner.rate(card);
        }

        assertThat(learner.exams().at("/nearest/newCards"))
            .hasToString("{\"waiting\":29,\"startable\":%d,\"dailyLimit\":%d}".formatted(startable, limit));
    }

    @Test
    void waitingCardsFollowTheQueueAndLeaveOutPausedAndDeletedCards() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 4);
        String reviewer = learner.savedReviewer(3);
        learner.deck("Not covered", 5);
        learner.save(UUID.randomUUID(), "Midterm", "2026-12-21", "EXAM", deck, reviewer);
        assertThat(waiting(learner)).isEqualTo(7);

        learner.send(delete("/api/v1/cards/" + learner.cards(deck).getFirst()));
        assertThat(waiting(learner)).isEqualTo(6);
        String reviewerPause = "/api/v1/me/saved-sets/" + number(reviewer) + "/pause";
        learner.send(put(reviewerPause));
        assertThat(waiting(learner)).isEqualTo(3);
        learner.send(put("/api/v1/decks/" + number(deck) + "/archive"));
        assertThat(waiting(learner)).isZero();
        assertThat(learner.exams().at("/choices/0/paused").asBoolean()).isTrue();

        learner.send(delete(reviewerPause));
        assertThat(waiting(learner)).isEqualTo(3);
        jdbc.update("delete from schedules where user_id = ?", learner.id);
        assertThat(waiting(learner)).as("cards that still need a stored schedule").isEqualTo(3);
    }

    private static int waiting(Learner learner) throws Exception {
        return learner.exams().at("/nearest/newCards/waiting").asInt();
    }

    @Test
    void studyDoneCountsEachCoveredCardAndManilaDayOnce() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 3);
        String reviewer = learner.savedReviewer(1);
        final String outside = learner.deck("Chemistry", 1);
        learner.save(UUID.randomUUID(), "Midterm", "2026-12-31", "EXAM", deck, reviewer);
        assertThat(learner.exams().at("/nearest/studyDone").isNull()).isTrue();

        long first = learner.cards(deck).getFirst();
        learner.rate(first);
        learner.rate(learner.cards(deck).get(1));
        now.set(Instant.parse("2026-12-20T04:00:00Z"));
        learner.rate(learner.cards(outside).getFirst());
        now.set(Instant.parse("2026-12-30T04:00:00Z"));
        learner.rate(first);
        learner.rate(learner.cards(reviewer).getFirst());

        assertThat(learner.exams().at("/nearest/studyDone")).hasToString("{\"cards\":3,\"days\":2}");
        now.set(Instant.parse("2026-12-31T04:00:00Z"));
        assertThat(learner.exams().at("/nearest/studyDone")).hasToString("{\"cards\":3,\"days\":2}");
    }

    @Test
    void countsTheCardsOfEveryExamThatDayOnce() throws Exception {
        var learner = new Learner();
        String shared = learner.deck("Cell Biology", 4);
        String extra = learner.deck("Genetics", 3);
        String reviewer = learner.savedReviewer(2);
        String later = learner.deck("Chemistry", 5);
        learner.save(UUID.randomUUID(), "Midterm", "2026-12-17", "EXAM", shared, reviewer);
        learner.save(UUID.randomUUID(), "Quiz", "2026-12-17", "QUIZ", shared, extra, reviewer);
        learner.save(UUID.randomUUID(), "Later quiz", "2026-12-18", "QUIZ", later);
        assertThat(waiting(learner)).isEqualTo(9);

        learner.rate(learner.cards(shared).getFirst());
        learner.rate(learner.cards(extra).getFirst());
        learner.rate(learner.cards(later).getFirst());
        assertThat(waiting(learner)).isEqualTo(7);
        assertThat(learner.exams().at("/nearest/studyDone")).hasToString("{\"cards\":2,\"days\":1}");
    }

    @Test
    void studyDoneIsZeroWithoutReviews() throws Exception {
        var learner = new Learner();
        learner.save(UUID.randomUUID(), "Midterm", "2026-12-17", "EXAM", learner.deck("Cell Biology", 1));
        assertThat(learner.exams().at("/nearest/studyDone")).hasToString("{\"cards\":0,\"days\":0}");
    }

    @Test
    void deletedDeckLeavesTheExamAndComesBackWhenRestored() throws Exception {
        var learner = new Learner();
        String kept = learner.deck("Cell Biology", 1);
        String deleted = learner.deck("Genetics", 2);
        UUID exam = UUID.randomUUID();
        learner.save(exam, "Midterm", "2026-12-21", "EXAM", kept, deleted);
        final UUID deletion = learner.deleteDeck(deleted, "Genetics");

        var withoutDeck = learner.exams();
        assertThat(withoutDeck.at("/exams/0/covers")).hasToString("[\"" + kept + "\"]");
        assertThat(withoutDeck.get("choices")).hasSize(1);
        assertThat(withoutDeck.at("/nearest/newCards/waiting").asInt()).isOne();
        learner.save(exam, "Renamed", "2026-12-21", "EXAM", kept);
        learner.send(post("/api/v1/decks/deletions/" + deletion + "/undo"));
        assertThat(learner.exams().at("/exams/0/covers")).hasSize(2);

        learner.deleteDeck(deleted, "Genetics");
        now.set(Instant.parse("2026-12-18T04:00:00Z"));
        deckCleanup.purgeExpired();
        assertThat(
            jdbc.queryForObject(
                "select count(*) from exam_date_collections where user_id = ?",
                Integer.class,
                learner.id))
            .isOne();
    }

    @Test
    void removedSavedReviewerLeavesTheExamAndComesBackWhenSavedAgain() throws Exception {
        var learner = new Learner();
        String reviewer = learner.savedReviewer(2);
        UUID exam = UUID.randomUUID();
        learner.save(exam, "Midterm", "2026-12-21", "EXAM", reviewer);
        learner.send(delete("/api/v1/sets/" + number(reviewer) + "/save"));
        var exams = learner.exams();
        assertThat(exams.get("exams")).hasSize(1);
        assertThat(exams.at("/exams/0/covers").isEmpty()).isTrue();
        assertThat(exams.at("/nearest/newCards/waiting").asInt()).isZero();

        String deck = learner.deck("Cell Biology", 1);
        learner.save(exam, "Renamed", "2026-12-21", "EXAM", deck);
        learner.send(post("/api/v1/sets/" + number(reviewer) + "/save"));
        assertThat(learner.exams().at("/exams/0/covers")).hasToString("[\"" + deck + "\",\"" + reviewer + "\"]");
        assertThat(waiting(learner)).isEqualTo(3);
    }

    @Test
    void laterExamsWithinTwoWeeksShareTheRoomForNewCards() throws Exception {
        var learner = new Learner();
        String quizDeck = learner.deck("Cell Biology", 30);
        String examDeck = learner.deck("Genetics", 40);
        learner.save(UUID.randomUUID(), "Quiz", "2026-12-19", "QUIZ", quizDeck);
        learner.save(UUID.randomUUID(), "Midterm", "2026-12-20", "EXAM", quizDeck, examDeck);
        learner.save(UUID.randomUUID(), "Lab practical", "2026-12-28", "EXAM", learner.deck("Anatomy", 5));
        learner.save(UUID.randomUUID(), "Board exam", "2027-01-10", "EXAM", learner.savedReviewer(300));

        var exams = learner.exams();
        assertThat(exams.at("/nearest/date").asString()).isEqualTo("2026-12-19");
        assertThat(exams.at("/nearest/newCards")).hasToString("{\"waiting\":70,\"startable\":40,\"dailyLimit\":10}");
        assertThat(exams.get("nextStartDay"))
            .hasToString("{\"date\":\"2026-12-19\",\"newCards\":{\"waiting\":30,\"startable\":30,\"dailyLimit\":10}}");

        now.set(Instant.parse("2026-12-19T04:00:00Z"));
        exams = learner.exams();
        assertThat(exams.at("/nearest/newCards").isNull()).isTrue();
        assertThat(exams.get("nextStartDay"))
            .hasToString("{\"date\":\"2026-12-20\",\"newCards\":{\"waiting\":70,\"startable\":10,\"dailyLimit\":10}}");
    }

    @ParameterizedTest
    @CsvSource(textBlock = """
        2026-12-30, '{"waiting":205,"startable":140,"dailyLimit":10}'
        2026-12-31, '{"waiting":5,"startable":30,"dailyLimit":10}'
        """)
    void countsLaterExamsOnlyWithinTwoWeeks(String examDate, String newCards) throws Exception {
        var learner = new Learner();
        learner.save(UUID.randomUUID(), "Quiz", "2026-12-19", "QUIZ", learner.deck("Cell Biology", 5));
        learner.save(UUID.randomUUID(), "Final", examDate, "EXAM", learner.deck("Genetics", 200));

        assertThat(learner.exams().at("/nearest/newCards")).hasToString(newCards);
    }

    @Test
    void reportsTheNearestDayWhenNoLaterDayIsShort() throws Exception {
        var learner = new Learner();
        learner.save(UUID.randomUUID(), "Quiz", "2026-12-22", "QUIZ", learner.deck("Cell Biology", 10));
        learner.save(UUID.randomUUID(), "Final", "2026-12-28", "EXAM", learner.deck("Genetics", 90));

        assertThat(learner.exams().at("/nearest/newCards"))
            .hasToString("{\"waiting\":10,\"startable\":60,\"dailyLimit\":10}");
    }

    private static void assertRefused(MvcResult result, int status, String reason) throws Exception {
        assertThat(result.getResponse().getStatus()).isEqualTo(status);
        assertThat(result.getResponse().getContentAsString()).contains("\"reason\":\"" + reason + "\"");
    }

    private static String number(String topic) {
        return topic.substring(topic.indexOf('-') + 1);
    }

    private MockHttpServletRequestBuilder draft(UUID id, String name, String date, String type, String... covers) {
        var fields = new HashMap<String, Object>();
        fields.put("name", name);
        fields.put("date", date);
        fields.put("type", type);
        fields.put("covers", covers);
        return put(EXAMS + "/" + id).contentType("application/json").content(json.writeValueAsString(fields));
    }

    private JsonNode body(MvcResult result) throws Exception {
        assertThat(result.getResponse().getStatus()).isBetween(200, 299);
        assertThat(result.getResponse().getHeader("Cache-Control")).contains("no-store");
        return json.readTree(result.getResponse().getContentAsString());
    }

    private final class Learner {
        private final Cookie session = AccountFixtures.signedIn(mvc)[0];
        private final Cookie csrf = mvc.perform(get("/api/v1/auth/csrf").cookie(session))
            .andReturn()
            .getResponse()
            .getCookie("XSRF-TOKEN");
        private final UUID id = jdbc.queryForObject(
            "select id from users where username = ?",
            UUID.class,
            body(send(get("/api/v1/me"))).get("username").asString());

        Learner() throws Exception {
        }

        MvcResult send(MockHttpServletRequestBuilder request) throws Exception {
            return mvc.perform(request.cookie(session, csrf).header("X-XSRF-TOKEN", csrf.getValue())).andReturn();
        }

        JsonNode exams() throws Exception {
            return body(send(get(EXAMS)));
        }

        JsonNode save(UUID exam, String name, String date, String type, String... covers) throws Exception {
            return body(send(draft(exam, name, date, type, covers)));
        }

        String deck(String title, int cards) throws Exception {
            String deck = body(
                send(
                    post("/api/v1/decks").contentType("application/json")
                        .content(json.writeValueAsString(Map.of("title", title)))))
                .get("id")
                .asString();
            var drafts = IntStream.range(0, cards)
                .mapToObj(number -> Map.of("question", "Question " + number, "answer", "Answer"))
                .toList();
            body(
                send(
                    post("/api/v1/decks/" + deck + "/import").contentType("application/json")
                        .header("Idempotency-Key", UUID.randomUUID())
                        .content(json.writeValueAsString(Map.of("cards", drafts)))));
            return "deck-" + deck;
        }

        UUID deleteDeck(String deck, String title) throws Exception {
            UUID deletion = UUID.randomUUID();
            var selection = Map.of("id", number(deck), "title", title, "archived", false);
            body(
                send(
                    post("/api/v1/decks/deletions").contentType("application/json")
                        .header("Idempotency-Key", deletion)
                        .content(json.writeValueAsString(Map.of("action", "DELETE", "decks", List.of(selection))))));
            return deletion;
        }

        String savedReviewer(int cards) throws Exception {
            long set = jdbc.queryForObject("""
                insert into sets(set_key,title,description,publisher_name,subject,save_allowed,created_at,updated_at)
                values (?, 'General Biology Reviewer', '', 'Revue', 'Biology', true, now(), now()) returning id
                """, Long.class, UUID.randomUUID().toString());
            jdbc.update("""
                insert into cards(set_id, content_key, position, question, answer, created_at, updated_at)
                select ?, gen_random_uuid()::text, n, 'Question', 'Answer', now(), now() from generate_series(1, ?) n
                """, set, cards);
            body(send(post("/api/v1/sets/" + set + "/save")));
            return "set-" + set;
        }

        List<Long> cards(String topic) {
            return jdbc.queryForList("""
                select id from cards
                where ? in ('deck-' || deck_id, 'set-' || set_id) and retired_at is null order by id
                """, Long.class, topic);
        }

        void rate(long card) throws Exception {
            long version = jdbc.queryForObject(
                "select version from schedules where user_id = ? and card_id = ?",
                Long.class,
                id,
                card);
            var rating = Map.of(
                "rating",
                "GOOD",
                "attemptMode",
                "ANSWERED",
                "requestId",
                UUID.randomUUID(),
                "expectedVersion",
                version,
                "contentVersion",
                1);
            body(
                send(
                    post("/api/v1/reviews/" + card).contentType("application/json")
                        .content(json.writeValueAsString(rating))));
        }

        List<Map<String, Object>> schedules() {
            return jdbc.queryForList("""
                select card_id, version, scheduler_id, scheduler_state::text, next_review_date, last_reviewed_at,
                    xmin::text as row_version
                from schedules where user_id = ? order by card_id
                """, id);
        }
    }
}
