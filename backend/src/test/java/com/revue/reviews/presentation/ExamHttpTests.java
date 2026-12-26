package com.revue.reviews.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountFixtures;
import com.revue.reviews.application.ExamService;
import com.revue.reviews.domain.DailyReviewScheduler;
import com.revue.reviews.infrastructure.persistence.ExpiredDeckCleanup;
import jakarta.servlet.http.Cookie;
import java.sql.Array;
import java.sql.Date;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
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
        String quizDeck = learner.deck("Cell Biology", 25);
        String sharedReviewer = learner.savedReviewer(5);
        String examDeck = learner.deck("Genetics", 40);
        learner.save(UUID.randomUUID(), "Quiz", "2026-12-19", "QUIZ", quizDeck, sharedReviewer);
        learner.save(UUID.randomUUID(), "Midterm", "2026-12-20", "EXAM", quizDeck, examDeck, sharedReviewer);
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

    @ParameterizedTest
    @CsvSource({"2026-12-31, 0, false", "2026-12-30, 0, true", "2026-12-16, 0, true", "2026-12-16, 1, false"})
    void examCardsLeadFromFourteenDaysBeforeThroughTheDay(String examDate, int daysLater, boolean leads)
        throws Exception {
        var learner = new Learner();
        String other = learner.deck("History", 5);
        String covered = learner.deck("Cell Biology", 5);
        learner.makeDue(other, 1, "2026-12-10");
        learner.makeDue(covered, 1, "2026-12-11");
        learner.save(UUID.randomUUID(), "Midterm", examDate, "EXAM", covered);
        now.set(now.get().plus(Duration.ofDays(daysLater)));

        var queue = learner.queue();

        if (leads) {
            assertThat(decksOfCards(queue))
                .containsExactly("Cell Biology", "History", "Cell Biology", "Cell Biology", "Cell Biology");
            assertThat(dueTopics(queue)).containsExactly("Cell Biology: 1, Midterm", "History: 1, null");
        } else {
            assertThat(decksOfCards(queue)).containsExactly("History", "Cell Biology", "History", "History", "History");
            assertThat(dueTopics(queue)).containsExactly("History: 1, null", "Cell Biology: 1, null");
        }
    }

    @Test
    void onAnExamsOwnDayDueCardsLeadAndNewCardsFollowLaterExams() throws Exception {
        var learner = new Learner();
        final String outside = learner.deck("History", 1);
        String tomorrow = learner.deck("Cell Biology", 1);
        String both = learner.deck("Algebra", 1);
        String today = learner.deck("Statistics", 1);
        learner.save(UUID.randomUUID(), "Math quiz", TODAY, "QUIZ", both, today);
        learner.save(UUID.randomUUID(), "Science exam", "2026-12-17", "EXAM", both, tomorrow);

        var allNew = learner.queue();
        assertThat(decksOfCards(allNew)).containsExactly("Cell Biology", "Algebra", "Statistics", "History");
        assertThat(newTopics(allNew))
            .containsExactly("Cell Biology: 1, Science exam", "Algebra: 1, Science exam", "Statistics: 1, Math quiz");

        for (String deck : List.of(outside, tomorrow, both, today)) {
            learner.makeDue(deck, 1, "2026-12-10");
        }
        var allDue = learner.queue();
        assertThat(decksOfCards(allDue)).containsExactly("Algebra", "Statistics", "Cell Biology", "History");
        assertThat(dueTopics(allDue)).containsExactly(
            "Algebra: 1, Math quiz",
            "Statistics: 1, Math quiz",
            "Cell Biology: 1, Science exam",
            "History: 1, null");
    }

    @Test
    void dueCardsOutsideTheExamComeBeforeItsNewCards() throws Exception {
        var learner = new Learner();
        String covered = learner.deck("Cell Biology", 2);
        String other = learner.deck("History", 1);
        learner.makeDue(other, 1, TODAY);
        learner.save(UUID.randomUUID(), "Midterm", "2026-12-21", "EXAM", covered);

        var queue = learner.queue();
        assertThat(decksOfCards(queue)).containsExactly("History", "Cell Biology", "Cell Biology");
        assertThat(dueTopics(queue)).containsExactly("History: 1, null");
        assertThat(newTopics(queue)).containsExactly("Cell Biology: 2, Midterm");
    }

    @Test
    void decksOfOneExamFollowReviewDateThenCreation() throws Exception {
        var learner = new Learner();
        String older = learner.deck("Cell Biology", 1);
        String newer = learner.deck("Genetics", 1);
        learner.save(UUID.randomUUID(), "Midterm", "2026-12-21", "EXAM", newer, older);
        assertThat(decksOfCards(learner.queue())).containsExactly("Cell Biology", "Genetics");
        learner.makeDue(older, 1, "2026-12-12");
        learner.makeDue(newer, 1, "2026-12-11");
        assertThat(decksOfCards(learner.queue())).containsExactly("Genetics", "Cell Biology");
        learner.makeDue(newer, 1, "2026-12-12");
        assertThat(decksOfCards(learner.queue())).containsExactly("Cell Biology", "Genetics");
    }

    @Test
    void nearerExamsLeadAndSameDayExamsLeadQuizzes() throws Exception {
        var learner = new Learner();
        String later = learner.deck("Chemistry", 1);
        String quiz = learner.deck("Algebra", 1);
        String shared = learner.deck("Genetics", 1);
        String exam = learner.savedReviewer(1);
        learner.save(UUID.randomUUID(), "Final", "2026-12-22", "EXAM", later, shared);
        learner.save(UUID.randomUUID(), "Math quiz", "2026-12-21", "QUIZ", quiz, shared);
        learner.save(UUID.randomUUID(), "Midterm", "2026-12-21", "EXAM", exam, shared);

        assertThat(newTopics(learner.queue())).containsExactly(
            "Genetics: 1, Midterm",
            "General Biology Reviewer: 1, Midterm",
            "Algebra: 1, Math quiz",
            "Chemistry: 1, Final");
        for (String topic : List.of(later, quiz, shared, exam)) {
            learner.makeDue(topic, 1, "2026-12-10");
        }
        assertThat(dueTopics(learner.queue())).containsExactly(
            "Genetics: 1, Midterm",
            "General Biology Reviewer: 1, Midterm",
            "Algebra: 1, Math quiz",
            "Chemistry: 1, Final");
    }

    @Test
    void newTopicsStopAtWhatIsLeftOfTheAllowance() throws Exception {
        var learner = new Learner();
        String other = learner.deck("History", 20);
        String first = learner.deck("Cell Biology", 3);
        String second = learner.deck("Genetics", 3);
        learner.save(UUID.randomUUID(), "Midterm", "2026-12-21", "EXAM", first, second);
        var started = learner.cards(other);
        for (long card : started.subList(0, 6)) {
            learner.rate(card);
        }
        assertThat(newTopics(learner.queue())).containsExactly("Cell Biology: 3, Midterm", "Genetics: 1, Midterm");

        for (long card : started.subList(6, 10)) {
            learner.rate(card);
        }
        assertThat(newTopics(learner.queue())).isEmpty();
    }

    @Test
    void decksWithDueAndNewCardsAreListedOnceAndCanUseTheWholeAllowance() throws Exception {
        var learner = new Learner();
        String mixed = learner.deck("Cell Biology", 11);
        String fresh = learner.deck("Genetics", 3);
        learner.save(UUID.randomUUID(), "Midterm", "2026-12-21", "EXAM", mixed, fresh);
        learner.makeDue(mixed, 1, TODAY);
        var full = learner.queue();
        assertThat(dueTopics(full)).containsExactly("Cell Biology: 1, Midterm");
        assertThat(newTopics(full)).isEmpty();

        learner.makeDue(mixed, 3, TODAY);
        var roomForTwo = learner.queue();
        assertThat(dueTopics(roomForTwo)).containsExactly("Cell Biology: 3, Midterm");
        assertThat(newTopics(roomForTwo)).containsExactly("Genetics: 2, Midterm");
    }

    @Test
    void pausedDeletedAndRemovedTopicsStayOutOfTheExamsPlace() throws Exception {
        var learner = new Learner();
        String paused = learner.deck("Cell Biology", 1);
        String deleted = learner.deck("Genetics", 1);
        String reviewer = learner.savedReviewer(1);
        learner.save(UUID.randomUUID(), "Midterm", "2026-12-21", "EXAM", paused, deleted, reviewer);
        assertThat(learner.queue().get("newTopics")).hasSize(3);

        learner.send(put("/api/v1/decks/" + number(paused) + "/archive"));
        learner.deleteDeck(deleted, "Genetics");
        assertThat(newTopics(learner.queue())).containsExactly("General Biology Reviewer: 1, Midterm");
        String reviewerPause = "/api/v1/me/saved-sets/" + number(reviewer) + "/pause";
        learner.send(put(reviewerPause));
        assertThat(newTopics(learner.queue())).isEmpty();
        learner.send(delete(reviewerPause));
        learner.send(delete("/api/v1/sets/" + number(reviewer) + "/save"));
        assertThat(newTopics(learner.queue())).isEmpty();
    }

    @Test
    void savingAnExamChangesNoOneTopicBatchAndNoSchedule() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 6);
        learner.makeDue(deck, 2, "2026-12-12");
        final var schedules = learner.schedules();
        String oneTopic = "?includeNew=true&topic=" + deck;
        final var before = learner.queue(oneTopic);

        learner.save(UUID.randomUUID(), "Math quiz", TODAY, "QUIZ", deck);
        learner.save(UUID.randomUUID(), "Midterm", "2026-12-21", "EXAM", deck);

        assertThat(learner.queue(oneTopic)).isEqualTo(before);
        learner.queue();
        assertThat(learner.schedules()).isEqualTo(schedules);
    }

    @Test
    void examCardsStillMissingStoredSchedulesCountAsNew() throws Exception {
        var learner = new Learner();
        learner.deck("History", 10);
        String covered = learner.deck("Cell Biology", 3);
        learner.save(UUID.randomUUID(), "Midterm", "2026-12-21", "EXAM", covered);
        jdbc.update("delete from schedules where user_id = ?", learner.id);
        assertThat(newTopics(learner.queue())).containsExactly("Cell Biology: 3, Midterm");
    }

    @Test
    void anotherLearnersExamOverTheSameReviewerChangesNothing() throws Exception {
        var learner = new Learner();
        var other = new Learner();
        learner.deck("History", 1);
        String reviewer = learner.savedReviewer(1);
        other.send(post("/api/v1/sets/" + number(reviewer) + "/save"));
        other.save(UUID.randomUUID(), "Midterm", "2026-12-21", "EXAM", reviewer);

        assertThat(newTopics(other.queue())).containsExactly("General Biology Reviewer: 1, Midterm");
        var queue = learner.queue();
        assertThat(newTopics(queue)).isEmpty();
        assertThat(decksOfCards(queue)).containsExactly("History", "General Biology Reviewer");
    }

    @Test
    void forecastCountsItsOwnExamsCardsOnceAndAveragesTheirRecall() throws Exception {
        var learner = new Learner();
        now.set(Instant.parse("2026-12-10T04:00:00Z"));
        String main = learner.deck("Cell Biology", 5);
        final String shared = learner.deck("Genetics", 3);
        final String reviewer = learner.savedReviewer(3);
        List<Long> cards = learner.cards(main);
        long reviewedEarlier = cards.get(0);
        long retired = cards.get(4);
        learner.rate(reviewedEarlier, "AGAIN");
        learner.rate(retired, "EASY");
        setTime();
        final String pausedReviewer = learner.savedReviewer(2);
        final String removedReviewer = learner.savedReviewer(2);
        String pausedDeck = learner.deck("Algebra", 2);
        String deletedDeck = learner.deck("Statistics", 2);
        final String onlyTheOtherTests = learner.deck("History", 4);
        long reviewedToday = cards.get(1);
        learner.rate(reviewedToday, "GOOD");
        for (String topic : List.of(shared, reviewer, pausedReviewer, removedReviewer, pausedDeck, deletedDeck)) {
            learner.rate(learner.cards(topic).getFirst(), "HARD");
        }
        learner.rate(learner.cards(onlyTheOtherTests).getFirst());

        UUID exam = UUID.randomUUID();
        String[] visible = {main, shared, pausedDeck, reviewer, pausedReviewer};
        learner.save(
            exam,
            "Midterm",
            "2026-12-21",
            "EXAM",
            Stream.concat(Stream.of(visible), Stream.of(removedReviewer, deletedDeck)).toArray(String[]::new));
        learner.save(UUID.randomUUID(), "Same-day quiz", "2026-12-22", "QUIZ", shared, onlyTheOtherTests);
        jdbc.update("delete from schedules where user_id = ? and card_id = ?", learner.id, cards.get(3));
        learner.send(delete("/api/v1/cards/" + retired));
        jdbc.update("update cards set retired_at = now() where id = ?", learner.cards(reviewer).getLast());
        learner.send(put("/api/v1/me/saved-sets/" + number(pausedReviewer) + "/pause"));
        learner.send(put("/api/v1/decks/" + number(pausedDeck) + "/archive"));
        learner.send(delete("/api/v1/sets/" + number(removedReviewer) + "/save"));
        learner.deleteDeck(deletedDeck, "Statistics");
        learner.save(exam, "Midterm", "2026-12-22", "EXAM", visible);

        var forecast = learner.forecasts(exam).getLast();
        assertThat(forecast).containsEntry("recorded_at", Timestamp.from(now.get()))
            .containsEntry("exam_date", Date.valueOf("2026-12-22"))
            .containsEntry("days_left", 6)
            .containsEntry("covered_cards", 13)
            .containsEntry("unstarted_cards", 5)
            .containsEntry("reviewed_cards", 6)
            .containsEntry("scheduler_id", DailyReviewScheduler.PROFILE);
        assertThat(covers(forecast)).containsExactlyInAnyOrder(visible);

        double sameDayReviews = Stream
            .of(
                reviewedToday,
                learner.cards(shared).getFirst(),
                learner.cards(reviewer).getFirst(),
                learner.cards(pausedReviewer).getFirst(),
                learner.cards(pausedDeck).getFirst())
            .mapToDouble(card -> fsrsRecall(learner.stability(card), 6))
            .sum();
        double expected = (fsrsRecall(learner.stability(reviewedEarlier), 12) + sameDayReviews) / 6;
        assertThat((double) forecast.get("predicted_recall")).isCloseTo(expected, within(1e-12)).isBetween(0.1, 0.99);
    }

    /** The FSRS-6 forgetting curve with the pinned library's default decay. */
    private static double fsrsRecall(double stability, int days) {
        double decay = -0.2;
        return Math.pow(1 + (Math.pow(0.9, 1 / decay) - 1) * days / stability, decay);
    }

    @Test
    void forecastAveragesOnlyCardsUnderTheCurrentSchedulerProfile() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 2);
        UUID exam = UUID.randomUUID();
        learner.save(exam, "Midterm", "2026-12-21", "EXAM", deck);
        assertThat(learner.forecasts(exam).getLast()).containsEntry("reviewed_cards", 0)
            .containsEntry("predicted_recall", null);

        long current = learner.cards(deck).getFirst();
        long older = learner.cards(deck).getLast();
        learner.rate(current, "GOOD");
        learner.rate(older, "AGAIN");
        jdbc.update("update schedules set scheduler_id = 'older' where card_id = ?", older);
        learner.save(exam, "Midterm", "2026-12-20", "EXAM", deck);
        var mixed = learner.forecasts(exam).getLast();
        assertThat(mixed).containsEntry("reviewed_cards", 2);
        assertThat((double) mixed.get("predicted_recall"))
            .isCloseTo(fsrsRecall(learner.stability(current), 4), within(1e-12));

        jdbc.update("update schedules set scheduler_id = 'older' where card_id = ?", current);
        learner.save(exam, "Midterm", "2026-12-19", "EXAM", deck);
        assertThat(learner.forecasts(exam).getLast()).containsEntry("reviewed_cards", 2)
            .containsEntry("predicted_recall", null);
    }

    @Test
    void eachNewDateOrDeckChangeOfAnUpcomingExamWritesOneForecast() throws Exception {
        var learner = new Learner();
        String first = learner.deck("Cell Biology", 1);
        String second = learner.deck("Genetics", 1);
        UUID exam = UUID.randomUUID();
        learner.save(exam, "Midterm", "2026-12-18", "EXAM", second, first);
        assertThat(learner.forecasts(exam)).hasSize(1);
        learner.save(exam, "Midterm", "2026-12-18", "EXAM", second, first);
        learner.save(exam, "Midterm", "2026-12-18", "EXAM", first, second);
        learner.save(exam, "Biology quiz", "2026-12-18", "QUIZ", second, first);
        assertRefused(learner.send(draft(exam, "Quiz", "2026-12-15", "QUIZ", first)), 422, "INVALID_DATE");
        assertRefused(learner.send(draft(exam, "Quiz", "2026-12-19", "QUIZ", "deck-0")), 409, "DECK_UNAVAILABLE");
        assertThat(learner.forecasts(exam)).as("after retries, a rename and refused saves").hasSize(1);

        learner.save(exam, "Biology quiz", "2026-12-18", "QUIZ", first);
        assertThat(learner.forecasts(exam)).extracting(ExamHttpTests::covers)
            .containsExactly(List.of(second, first), List.of(first));
        learner.save(exam, "Biology quiz", TODAY, "QUIZ", first);
        assertThat(learner.forecasts(exam)).hasSize(3)
            .last()
            .satisfies(forecast -> assertThat(forecast).containsEntry("days_left", 0));

        now.set(Instant.parse("2026-12-20T04:00:00Z"));
        learner.save(exam, "Renamed quiz", TODAY, "QUIZ", first);
        assertThat(learner.forecasts(exam)).as("after a new name on a past exam").hasSize(3);
        learner.save(exam, "Renamed quiz", "2026-12-23", "QUIZ", first);
        assertThat(learner.forecasts(exam)).hasSize(4)
            .last()
            .satisfies(
                forecast -> assertThat(forecast).containsEntry("exam_date", Date.valueOf("2026-12-23"))
                    .containsEntry("days_left", 3));

        learner.send(delete(EXAMS + "/" + exam));
        assertThat(learner.forecasts(exam)).isEmpty();
    }

    @Test
    void theNewestForecastMakesRoomOnceAnExamHasTwenty() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 1);
        UUID exam = UUID.randomUUID();
        UUID other = UUID.randomUUID();
        learner.save(other, "Final", "2027-03-01", "EXAM", deck);
        LocalDate firstDate = LocalDate.parse("2026-12-20");
        for (int day = 0; day < 20; day++) {
            learner.save(exam, "Midterm", firstDate.plusDays(day).toString(), "EXAM", deck);
        }
        var twenty = learner.forecasts(exam);
        assertThat(twenty).hasSize(20);

        learner.save(exam, "Midterm", "2027-02-01", "EXAM", deck);
        var after = learner.forecasts(exam);
        assertThat(after).hasSize(20);
        assertThat(after.subList(0, 19)).extracting("id")
            .isEqualTo(twenty.subList(0, 19).stream().map(row -> row.get("id")).toList());
        assertThat(after.getLast()).containsEntry("exam_date", Date.valueOf("2027-02-01"));
        assertThat(learner.forecasts(other)).hasSize(1);
    }

    @Test
    void oneClockReadDecidesTheForecastDayAcrossManilaMidnight() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 1);
        Instant midnight = Instant.parse("2026-12-16T16:00:00Z");
        int saved = 0;
        int refused = 0;
        for (int readsBeforeMidnight = 0; readsBeforeMidnight <= 12; readsBeforeMidnight++) {
            now.set(midnight.minusSeconds(readsBeforeMidnight));
            when(clock.instant()).thenAnswer(_ -> now.getAndUpdate(instant -> instant.plusSeconds(1)));
            UUID exam = UUID.randomUUID();
            int status = learner.send(draft(exam, "Quiz", TODAY, "QUIZ", deck)).getResponse().getStatus();
            if (status == 200) {
                saved++;
                var forecast = learner.forecasts(exam).getLast();
                var recordedAt = ((Timestamp) forecast.get("recorded_at")).toInstant();
                assertThat(recordedAt).isBefore(midnight);
                assertThat(forecast).containsEntry("days_left", 0);
            } else {
                refused++;
                assertThat(learner.forecasts(exam)).isEmpty();
            }
        }
        assertThat(saved).isPositive();
        assertThat(refused).isPositive();
    }

    @Test
    void deletingAnAccountDeletesItsForecasts() throws Exception {
        var learner = new Learner();
        UUID exam = UUID.randomUUID();
        learner.save(exam, "Midterm", "2026-12-21", "EXAM", learner.savedReviewer(1));
        assertThat(learner.forecasts(exam)).hasSize(1);
        jdbc.update("delete from schedules where user_id = ?", learner.id);
        jdbc.update("delete from saved_sets where user_id = ?", learner.id);
        jdbc.update("delete from users where id = ?", learner.id);
        assertThat(learner.forecasts(exam)).isEmpty();
    }

    @Test
    void resultsOpenAtManilaMidnightAfterTheExam() throws Exception {
        var learner = new Learner();
        UUID exam = UUID.randomUUID();
        learner.save(exam, "Midterm", "2026-12-21", "EXAM", learner.deck("Cell Biology", 1));
        now.set(Instant.parse("2026-12-21T15:59:59Z"));
        for (var request : List.of(
            result(exam, "{\"feel\":\"WELL\"}"),
            delete(EXAMS + "/" + exam + "/result"),
            put(EXAMS + "/" + exam + "/ask-later"),
            pause(exam))) {
            assertRefused(learner.send(request), 409, "EXAM_CHANGED");
        }
        assertThat(learner.exams().at("/exams/0/result").isNull()).isTrue();

        now.set(Instant.parse("2026-12-21T16:00:00Z"));
        assertThat(learner.saveResult(exam, "{\"feel\":\"WELL\"}").at("/exams/0/result")).hasToString("""
            {"feel":"WELL","score":null,"total":null,"scoreKind":null,"savedOn":"2026-12-22","studyDays":0}\
            """);
        now.set(Instant.parse("2026-12-22T16:00:00Z"));
        assertThat(learner.exams().at("/exams/0/result/studyDays").isNull()).isTrue();
    }

    @Test
    void feelingAndScoreEachKeepWhatAnotherDeviceSaved() throws Exception {
        var learner = new Learner();
        UUID exam = learner.pastExam(1);
        assertRefused(learner.send(result(exam, score("42", "50", "POINTS"))), 409, "EXAM_CHANGED");
        learner.saveResult(exam, "{\"feel\":\"BADLY\"}");
        learner.saveResult(exam, score("42.5", "50", "POINTS"));
        var changed = learner.saveResult(exam, "{\"feel\":\"VERY_WELL\"}").at("/exams/0/result");
        assertThat(changed.get("feel").asString()).isEqualTo("VERY_WELL");
        assertThat(changed.get("score").decimalValue()).isEqualByComparingTo("42.5");
        assertThat(changed.get("total").decimalValue()).isEqualByComparingTo("50");
        assertThat(changed.get("scoreKind").asString()).isEqualTo("POINTS");

        var both = learner.saveResult(exam, "{\"feel\":\"WELL\",\"score\":84,\"total\":100,\"scoreKind\":\"PERCENT\"}");
        assertThat(both.at("/exams/0/result/feel").asString()).isEqualTo("WELL");
        assertThat(both.at("/exams/0/result/scoreKind").asString()).isEqualTo("PERCENT");
        assertRefused(learner.send(result(UUID.randomUUID(), "{\"feel\":\"WELL\"}")), 409, "EXAM_CHANGED");
    }

    @ParameterizedTest
    @CsvSource({"0, 50, POINTS", "50, 50, POINTS", "42.5, 50, POINTS", "42.500, 50, POINTS", "84, 100, PERCENT",
        "9999.99, 9999.99, POINTS"})
    void savesScoresFromZeroThroughTheTotal(String score, String total, String kind) throws Exception {
        var learner = new Learner();
        UUID exam = learner.pastExam(1);
        learner.saveResult(exam, "{\"feel\":\"WELL\"}");
        var saved = learner.saveResult(exam, score(score, total, kind)).at("/exams/0/result");
        assertThat(saved.get("score").decimalValue()).isEqualByComparingTo(score);
        assertThat(saved.get("total").decimalValue()).isEqualByComparingTo(total);
    }

    @ParameterizedTest
    @ValueSource(strings = {"{}", "{\"feel\":\"WELL\",\"score\":42}", "{\"score\":42,\"total\":50}",
        "{\"total\":50,\"scoreKind\":\"POINTS\"}", "{\"score\":51,\"total\":50,\"scoreKind\":\"POINTS\"}",
        "{\"score\":0,\"total\":0,\"scoreKind\":\"POINTS\"}", "{\"score\":1,\"total\":10000,\"scoreKind\":\"POINTS\"}",
        "{\"score\":-1,\"total\":50,\"scoreKind\":\"POINTS\"}",
        "{\"score\":42.555,\"total\":50,\"scoreKind\":\"POINTS\"}",
        "{\"score\":1E-999999999,\"total\":50,\"scoreKind\":\"POINTS\"}",
        "{\"score\":42,\"total\":50,\"scoreKind\":\"PERCENT\"}"})
    void refusesAnUnusableScoreAndKeepsTheSavedResult(String unusable) throws Exception {
        var learner = new Learner();
        UUID exam = learner.pastExam(1);
        var saved = learner.saveResult(exam, "{\"feel\":\"WELL\",\"score\":40,\"total\":50,\"scoreKind\":\"POINTS\"}");
        assertRefused(learner.send(result(exam, unusable)), 422, "INVALID_RESULT");
        assertThat(learner.exams()).isEqualTo(saved);
    }

    @Test
    void logsEachResultChangeOnceWithoutTheAnswerTheScoreOrTheName(CapturedOutput output) throws Exception {
        var learner = new Learner();
        UUID exam = learner.pastExam(1);
        learner.send(put(EXAMS + "/" + exam + "/ask-later"));
        learner.send(put(EXAMS + "/" + exam + "/ask-later"));
        learner.saveResult(exam, "{\"feel\":\"NOT_WELL\"}");
        learner.saveResult(exam, score("8642.75", "9000", "POINTS"));
        String saved = learner.examRow(exam);
        learner.saveResult(exam, score("8642.750", "9000.0", "POINTS"));
        assertThat(learner.examRow(exam)).isEqualTo(saved);
        learner.send(result(exam, score("8643.21", "40", "POINTS")));
        learner.send(delete(EXAMS + "/" + exam + "/result"));
        String removed = learner.examRow(exam);
        learner.send(delete(EXAMS + "/" + exam + "/result"));
        assertThat(learner.examRow(exam)).isEqualTo(removed);

        assertThat(StructuredEvents.named(output, "exam.result_question_hidden")).hasSize(1);
        assertThat(StructuredEvents.named(output, "exam.result_removed")).hasSize(1);
        var results = StructuredEvents.named(output, "exam.result_saved");
        assertThat(results).extracting(event -> event.at("/exam/changed_fields").toString())
            .containsExactly("[\"feel\"]", "[\"score\"]");
        assertThat(results).extracting(event -> event.at("/state/from").asString())
            .containsExactly("absent", "present");
        assertThat(results).allSatisfy(event -> {
            assertThat(event.at("/entity/id").asString()).isEqualTo(exam.toString());
            assertThat(event.at("/actor/id").asString()).isEqualTo(learner.id.toString());
        });
        assertThat(output.getAll()).doesNotContainIgnoringCase("NOT_WELL", "8642.75", "8643.21", "Past midterm");
    }

    @Test
    void answeredExamKeepsItsDateAndDecksWhileItsNameAndTypeChange(CapturedOutput output) throws Exception {
        var learner = new Learner();
        final String biology = learner.deck("Cell Biology", 1);
        final String chemistry = learner.deck("Chemistry", 1);
        UUID exam = learner.pastExam(1, biology);
        String date = learner.exams().at("/exams/0/date").asString();
        var result = learner.saveResult(exam, "{\"feel\":\"WELL\",\"score\":40,\"total\":50,\"scoreKind\":\"POINTS\"}")
            .at("/exams/0/result");
        learner.send(put(EXAMS + "/" + exam + "/ask-later"));

        var renamed = learner.save(exam, "Past quiz", date, "QUIZ", biology);
        assertThat(renamed.at("/exams/0/result/feel")).isEqualTo(result.get("feel"));
        assertThat(renamed.at("/exams/0/result/score")).isEqualTo(result.get("score"));
        assertThat(renamed.at("/exams/0/askAfter").isNull()).isFalse();

        for (var refused : List.of(
            draft(exam, "Past quiz", "2026-12-30", "QUIZ", biology),
            draft(exam, "Past quiz", date, "QUIZ", chemistry),
            draft(exam, "Past quiz", date, "QUIZ", biology, chemistry),
            draft(exam, "Past quiz", date, "QUIZ"))) {
            assertRefused(learner.send(refused), 409, "EXAM_CHANGED");
        }
        assertThat(learner.exams()).isEqualTo(renamed);
        assertThat(StructuredEvents.named(output, "exam.changed"))
            .extracting(event -> event.at("/exam/changed_fields").toString())
            .containsExactly("[\"name\",\"type\"]");
    }

    @Test
    void postponedExamMovesWithItsDecksUntilItHasResult() throws Exception {
        var learner = new Learner();
        String biology = learner.deck("Cell Biology", 1);
        String chemistry = learner.deck("Chemistry", 1);
        UUID exam = learner.pastExam(1, biology);
        learner.send(put(EXAMS + "/" + exam + "/ask-later"));

        assertRefused(learner.send(draft(exam, "Past midterm", "2026-12-30", "EXAM", chemistry)), 409, "EXAM_CHANGED");
        var moved = learner.save(exam, "Past midterm", TODAY, "EXAM", biology);
        assertThat(moved.at("/exams/0/date").asString()).isEqualTo(TODAY);
        assertThat(moved.at("/exams/0/askAfter").isNull()).isTrue();
        var changed = learner.save(exam, "Past midterm", TODAY, "EXAM", chemistry);
        assertThat(changed.at("/exams/0/covers/0").asString()).isEqualTo(chemistry);
    }

    @Test
    void pastExamWithoutDecksCanStillBeRenamed() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 1);
        UUID exam = learner.pastExam(1, deck);
        String date = learner.exams().at("/exams/0/date").asString();
        learner.deleteDeck(deck, "Cell Biology");
        assertThat(learner.save(exam, "Renamed", date, "EXAM").at("/exams/0/name").asString()).isEqualTo("Renamed");
    }

    @Test
    void studyDaysCountThisExamsCardsThroughItsDay() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 2);
        String reviewer = learner.savedReviewer(1);
        String other = learner.deck("Chemistry", 1);
        UUID exam = UUID.randomUUID();
        UUID sameDay = UUID.randomUUID();
        learner.save(exam, "Midterm", "2026-12-18", "EXAM", deck, reviewer);
        learner.save(sameDay, "Quiz", "2026-12-18", "QUIZ", other);
        // Again is always due the next day. After Good the interval varies, so the card might not be due on the 19th.
        learner.rate(learner.cards(deck).getFirst(), "AGAIN");
        learner.rate(learner.cards(deck).getLast());
        now.set(Instant.parse("2026-12-17T04:00:00Z"));
        learner.rate(learner.cards(other).getFirst());
        long practiced = learner.cards(deck).getFirst();
        jdbc.update("""
            insert into practice_reveals(user_id, card_id, practiced_at, content_version, outcome)
            values (?, ?, ?, 1, 'REVEALED')
            """, learner.id, practiced, Timestamp.from(now.get()));
        now.set(Instant.parse("2026-12-18T04:00:00Z"));
        learner.rate(learner.cards(reviewer).getFirst());
        now.set(Instant.parse("2026-12-19T04:00:00Z"));
        learner.rate(learner.cards(deck).getFirst());

        learner.saveResult(exam, "{\"feel\":\"WELL\"}");
        var exams = learner.saveResult(sameDay, "{\"feel\":\"WELL\"}").get("exams");
        assertThat(exams.at("/0/result/studyDays").asInt()).isEqualTo(2);
        assertThat(exams.at("/1/result/studyDays").asInt()).isEqualTo(1);
    }

    @Test
    void askAfterFollowsWhatWasPutOff() throws Exception {
        var learner = new Learner();
        UUID exam = learner.pastExam(3);
        assertThat(learner.exams().at("/exams/0/askAfter").isNull()).isTrue();
        assertThat(learner.askLater(exam)).isEqualTo("2026-12-21");
        assertThat(learner.saveResult(exam, "{\"feel\":\"WELL\"}").at("/exams/0/askAfter").isNull()).isTrue();

        now.set(Instant.parse("2026-12-17T04:00:00Z"));
        assertThat(learner.askLater(exam)).isEqualTo("2026-12-19");
        assertThat(learner.saveResult(exam, "{\"feel\":\"BADLY\"}").at("/exams/0/askAfter").asString())
            .isEqualTo("2026-12-19");
        var removed = body(learner.send(delete(EXAMS + "/" + exam + "/result")));
        assertThat(removed.at("/exams/0/result").isNull()).isTrue();
        assertThat(removed.at("/exams/0/askAfter").asString()).isEqualTo("2026-12-21");
    }

    @Test
    void copiesTheAcceptedPrivacyNoticeVersionWithTheResult() throws Exception {
        var learner = new Learner();
        UUID exam = learner.pastExam(1);
        learner.saveResult(exam, "{\"feel\":\"WELL\"}");
        assertThat(learner.resultColumns(exam).get("result_notice_version")).isNull();
        learner.acceptPrivacyNotice("2026-12");
        learner.saveResult(exam, "{\"feel\":\"BADLY\"}");
        assertThat(learner.resultColumns(exam)).containsEntry("result_notice_version", "2026-12");
    }

    @Test
    void resultsStayPrivateAndLeaveEverySchedule() throws Exception {
        var owner = new Learner();
        UUID exam = owner.pastExam(1);
        owner.rate(owner.cards(owner.exams().at("/exams/0/covers/0").asString()).getFirst());
        final var schedules = owner.schedules();
        final var saved = owner.saveResult(exam, "{\"feel\":\"WELL\"}");
        var other = new Learner();
        for (var request : List.of(
            result(exam, "{\"feel\":\"BADLY\"}"),
            delete(EXAMS + "/" + exam + "/result"),
            put(EXAMS + "/" + exam + "/ask-later"),
            pause(exam))) {
            assertRefused(other.send(request), 409, "EXAM_CHANGED");
        }
        assertThat(owner.exams()).isEqualTo(saved);
        assertThat(
            mvc.perform(result(exam, "{\"feel\":\"BADLY\"}").cookie(owner.session))
                .andReturn()
                .getResponse()
                .getStatus())
            .isEqualTo(403);

        owner.saveResult(exam, score("40", "50", "POINTS"));
        owner.askLater(exam);
        owner.send(delete(EXAMS + "/" + exam + "/result"));
        assertThat(owner.schedules()).isEqualTo(schedules);
    }

    @Test
    void countsKeepersAndAcesOfOneExamByDeck() throws Exception {
        var learner = new Learner();
        String cells = learner.deck("Cell Biology", 5);
        String genetics = learner.deck("Genetics", 2);
        final String reviewer = learner.savedReviewer(3);
        UUID exam = UUID.randomUUID();
        learner.save(exam, "Biology midterm", "2026-12-21", "EXAM", cells, genetics, reviewer);
        assertThat(learner.keepersAndAces(exam)).isEqualTo(
            "%s 0 Keepers 0 Aces of 5, %s 0 Keepers 0 Aces of 2, %s 0 Keepers 0 Aces of 3"
                .formatted(cells, genetics, reviewer));

        learner.reviewed(learner.cards(cells).get(0), 60, 29);
        learner.reviewed(learner.cards(cells).get(1), 50, 30);
        learner.reviewed(learner.cards(cells).get(1), 20, 8);
        learner.reviewed(learner.cards(cells).get(2), 0, 45);
        learner.reviewed(learner.cards(cells).get(3), 10, 7);
        learner.reviewed(learner.cards(cells).get(3), 3, 1);
        learner.reviewed(learner.cards(cells).get(4), 8, 6);
        learner.reviewed(learner.cards(reviewer).getFirst(), 5, 30);
        String uncovered = learner.deck("Ecology", 1);
        learner.reviewed(learner.cards(uncovered).getFirst(), 5, 30);
        var other = new Learner();
        other.send(post("/api/v1/sets/" + number(reviewer) + "/save"));
        other.reviewed(other.cards(reviewer).get(1), 5, 30);

        assertThat(learner.keepersAndAces(exam)).isEqualTo(
            "%s 4 Keepers 2 Aces of 5, %s 0 Keepers 0 Aces of 2, %s 1 Keepers 1 Aces of 3"
                .formatted(cells, genetics, reviewer));
        learner.setPaused(cells);
        jdbc.update("update cards set retired_at = now() where id = ?", learner.cards(reviewer).getFirst());
        assertThat(learner.keepersAndAces(exam))
            .as("a paused deck keeps its Keepers and Aces, and a removed card is gone")
            .isEqualTo(
                "%s 4 Keepers 2 Aces of 5, %s 0 Keepers 0 Aces of 2, %s 0 Keepers 0 Aces of 2"
                    .formatted(cells, genetics, reviewer));
        learner.deleteDeck(genetics, "Genetics");
        assertThat(learner.keepersAndAces(exam))
            .isEqualTo("%s 4 Keepers 2 Aces of 5, %s 0 Keepers 0 Aces of 2".formatted(cells, reviewer));
    }

    @Test
    void stopsCountingCardsKeepersAndAcesAfterExamDay() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 6);
        var cards = learner.cards(deck);
        var examDayEnd = Instant.parse("2026-12-13T15:59:59.999Z");
        for (long card : cards.subList(0, 5)) {
            learner.addedAt(card, examDayEnd);
        }
        learner.addedAt(cards.get(5), examDayEnd.plusMillis(1));
        learner.reviewed(cards.get(0), 40, 30);
        learner.reviewed(cards.get(1), 3, 7);
        learner.reviewed(cards.get(2), 10, 7);
        learner.reviewed(cards.get(2), 2, 30);
        learner.reviewed(cards.get(3), 2, 30);

        UUID exam = learner.pastExam(3, deck);
        assertThat(learner.keepersAndAces(exam)).isEqualTo(deck + " 3 Keepers 1 Aces of 5");
    }

    @ParameterizedTest
    @CsvSource({"2026-12-20, false, true", "2026-12-21, false, false", "2026-12-20, true, false"})
    void saysWhenKeeperIsDueBeforeTheExam(LocalDate nextReview, boolean paused, boolean due) throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 2);
        learner.makeDue(deck, 1, nextReview.toString());
        UUID exam = UUID.randomUUID();
        learner.save(exam, "Biology midterm", "2026-12-21", "EXAM", deck);
        assertThat(learner.keepersDueBefore(exam)).as("a reviewed card that isn't a Keeper").isFalse();

        learner.reviewed(learner.cards(deck).getFirst(), 40, 7);
        if (paused) {
            learner.setPaused(deck);
        }
        assertThat(learner.keepersDueBefore(exam)).isEqualTo(due);
    }

    @Test
    void countsKeepersOfSavedReviewerInTheLibrary() throws Exception {
        var learner = new Learner();
        String reviewer = learner.savedReviewer(2);
        learner.makeDue(reviewer, 1, "2026-12-20");
        learner.reviewed(learner.cards(reviewer).getFirst(), 40, 30);
        UUID exam = UUID.randomUUID();
        learner.save(exam, "Biology midterm", "2026-12-21", "EXAM", reviewer);
        assertThat(learner.keepersDueBefore(exam)).isTrue();

        learner.setPaused(reviewer);
        assertThat(learner.keepersAndAces(exam)).isEqualTo(reviewer + " 1 Keepers 1 Aces of 2");
        assertThat(learner.keepersDueBefore(exam)).isFalse();

        body(learner.send(delete("/api/v1/sets/" + number(reviewer) + "/save")));
        assertThat(learner.keepersAndAces(exam)).isEmpty();
        assertThat(learner.keepersDueBefore(exam)).isFalse();
    }

    @Test
    void reportsStudyDoneUntilTheFirstKeeper() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 3);
        UUID exam = UUID.randomUUID();
        learner.save(exam, "Biology midterm", "2026-12-21", "EXAM", deck);
        assertThat(learner.studyDone(exam)).isEqualTo("0 cards over 0 days");

        var cards = learner.cards(deck);
        learner.reviewed(cards.get(0), 3, 1);
        learner.reviewed(cards.get(0), 2, 4);
        learner.reviewed(cards.get(1), 2, 6);
        assertThat(learner.studyDone(exam)).isEqualTo("2 cards over 2 days");

        learner.reviewed(cards.get(1), 0, 7);
        assertThat(learner.examAces(exam).get("studyDone").isNull()).isTrue();
    }

    @Test
    void refusesTheAcesOfAnExamThatIsNotTheLearners() throws Exception {
        UUID exam = UUID.randomUUID();
        var owner = new Learner();
        owner.save(exam, "Biology midterm", "2026-12-21", "EXAM", owner.deck("Cell Biology", 1));

        var request = get(EXAMS + "/" + exam + "/aces");
        assertRefused(new Learner().send(request), 409, "EXAM_CHANGED");
        assertThat(mvc.perform(get(EXAMS + "/" + exam + "/aces")).andReturn().getResponse().getStatus()).isEqualTo(401);
    }

    @Test
    void pausesOnlyTheChosenDecksAndRemembersTheAnswer(CapturedOutput output) throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 1);
        String kept = learner.deck("Genetics", 1);
        String reviewer = learner.savedReviewer(1);
        UUID exam = learner.pastExam(1, deck, kept, reviewer);
        for (String topic : List.of(deck, kept, reviewer)) {
            learner.makeDue(topic, 1, TODAY);
        }
        final var schedules = learner.schedules();
        assertThat(learner.exams().at("/exams/0/pauseAnswered").asBoolean()).isFalse();

        var paused = body(learner.send(pause(exam, deck, reviewer)));
        assertThat(paused.at("/exams/0/pauseAnswered").asBoolean()).isTrue();
        assertThat(pausedDecks(paused)).containsExactly(deck, reviewer);
        assertThat(dueTopics(learner.queue())).containsExactly("Genetics: 1, null");
        assertThat(learner.schedules()).isEqualTo(schedules);

        String saved = learner.examRow(exam);
        assertThat(body(learner.send(pause(exam, deck, reviewer)))).isEqualTo(paused);
        assertThat(learner.examRow(exam)).isEqualTo(saved);
        assertThat(pausedDecks(body(learner.send(pause(exam, kept))))).containsExactly(deck, kept, reviewer);

        var answers = StructuredEvents.named(output, "exam.pause_answered");
        assertThat(answers).singleElement().satisfies(event -> {
            assertThat(event.at("/entity/id").asString()).isEqualTo(exam.toString());
            assertThat(event.at("/actor/id").asString()).isEqualTo(learner.id.toString());
            assertThat(event.at("/state/to").asString()).isEqualTo("answered");
        });
        assertThat(StructuredEvents.named(output, "deck.archived")).hasSize(2);
        assertThat(StructuredEvents.named(output, "library.set_reviews_paused")).hasSize(1);
    }

    @Test
    void keepingEveryDeckIsRememberedUntilTheExamMoves() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 1);
        UUID exam = learner.pastExam(1, deck);
        var kept = body(learner.send(pause(exam)));
        assertThat(kept.at("/exams/0/pauseAnswered").asBoolean()).isTrue();
        assertThat(pausedDecks(kept)).isEmpty();

        String date = kept.at("/exams/0/date").asString();
        assertThat(learner.save(exam, "Renamed", date, "EXAM", deck).at("/exams/0/pauseAnswered").asBoolean()).isTrue();
        assertThat(learner.save(exam, "Renamed", TODAY, "EXAM", deck).at("/exams/0/pauseAnswered").asBoolean())
            .isFalse();
    }

    @Test
    void oneDeckThatCannotBePausedLeavesEveryDeckActive() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 1);
        String deleted = learner.deck("Genetics", 1);
        String outside = learner.deck("Chemistry", 1);
        UUID exam = learner.pastExam(1, deck, deleted);
        learner.deleteDeck(deleted, "Genetics");
        final var before = learner.exams();
        for (String unavailable : List.of(deleted, outside, "deck-0", "Cell Biology")) {
            assertRefused(learner.send(pause(exam, deck, unavailable)), 409, "DECK_UNAVAILABLE");
        }
        assertRefused(learner.send(pause(exam, deck, deck)), 422, "INVALID_EXAM");
        assertRefused(
            learner.send(put(EXAMS + "/" + exam + "/paused-decks").contentType("application/json").content("{}")),
            422,
            "INVALID_EXAM");
        assertThat(learner.exams()).isEqualTo(before);
    }

    private MockHttpServletRequestBuilder pause(UUID exam, String... decks) {
        return put(EXAMS + "/" + exam + "/paused-decks").contentType("application/json")
            .content(json.writeValueAsString(Map.of("decks", List.of(decks))));
    }

    private static List<String> pausedDecks(JsonNode exams) {
        return exams.get("choices")
            .valueStream()
            .filter(choice -> choice.get("paused").asBoolean())
            .map(choice -> choice.get("id").asString())
            .toList();
    }

    private static MockHttpServletRequestBuilder result(UUID exam, String body) {
        return put(EXAMS + "/" + exam + "/result").contentType("application/json").content(body);
    }

    private static String score(String score, String total, String kind) {
        return "{\"score\":%s,\"total\":%s,\"scoreKind\":\"%s\"}".formatted(score, total, kind);
    }

    private static List<String> covers(Map<String, Object> forecast) {
        try {
            return List.of((String[]) ((Array) forecast.get("covers")).getArray());
        } catch (SQLException unreadable) {
            throw new IllegalStateException(unreadable);
        }
    }

    private static List<String> decksOfCards(JsonNode queue) {
        return queue.get("cards").valueStream().map(card -> card.get("setTitle").asString()).toList();
    }

    private static List<String> dueTopics(JsonNode queue) {
        return topics(queue.get("topics"), "dueCards");
    }

    private static List<String> newTopics(JsonNode queue) {
        return topics(queue.get("newTopics"), "newCards");
    }

    private static List<String> topics(JsonNode topics, String count) {
        return topics.valueStream()
            .map(
                topic -> "%s: %d, %s".formatted(
                    topic.get("title").asString(),
                    topic.get(count).asInt(),
                    topic.get("examName").isNull() ? null : topic.get("examName").asString()))
            .toList();
    }

    private static void assertTopicsMatchTheBatch(JsonNode queue) {
        Stream.concat(queue.get("topics").valueStream(), queue.get("newTopics").valueStream())
            .findFirst()
            .ifPresent(
                first -> assertThat(queue.at("/cards/0/setTitle")).as("the first listed topic holds the first card")
                    .isEqualTo(first.get("title")));
        assertThat(queue.get("newTopics").valueStream().mapToInt(topic -> topic.get("newCards").asInt()).sum())
            .as("new cards offered by topic")
            .isLessThanOrEqualTo(queue.get("newCards").asInt());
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

        JsonNode queue() throws Exception {
            var queue = queue("");
            assertTopicsMatchTheBatch(queue);
            return queue;
        }

        JsonNode queue(String parameters) throws Exception {
            return body(send(get("/api/v1/cards/due" + parameters)));
        }

        JsonNode save(UUID exam, String name, String date, String type, String... covers) throws Exception {
            return body(send(draft(exam, name, date, type, covers)));
        }

        /** Saves an exam, then moves its date back, because the API refuses a new exam in the past. */
        UUID pastExam(int daysAgo) throws Exception {
            return pastExam(daysAgo, deck("Cell Biology", 1));
        }

        UUID pastExam(int daysAgo, String... covers) throws Exception {
            UUID exam = UUID.randomUUID();
            save(exam, "Past midterm", TODAY, "EXAM", covers);
            jdbc.update(
                "update exam_dates set exam_date = ? where user_id = ? and id = ?",
                LocalDate.parse(TODAY).minusDays(daysAgo),
                id,
                exam);
            return exam;
        }

        JsonNode saveResult(UUID exam, String result) throws Exception {
            return body(send(result(exam, result)));
        }

        String askLater(UUID exam) throws Exception {
            return body(send(put(EXAMS + "/" + exam + "/ask-later"))).at("/exams/0/askAfter").asString();
        }

        void acceptPrivacyNotice(String version) {
            jdbc.update(
                "update users set privacy_accepted_at = now(), privacy_notice_version = ? where id = ?",
                version,
                id);
        }

        Map<String, Object> resultColumns(UUID exam) {
            return jdbc.queryForMap("""
                select result_feel, result_score, result_total, result_score_kind, result_at, result_notice_version,
                    result_ask_after
                from exam_dates where user_id = ? and id = ?
                """, id, exam);
        }

        String examRow(UUID exam) {
            return jdbc.queryForObject(
                "select xmin::text || e::text from exam_dates e where user_id = ? and id = ?",
                String.class,
                id,
                exam);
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
            moveToTestClock("deck-" + deck);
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
            moveToTestClock("set-" + set);
            return "set-" + set;
        }

        /** Revue dates new cards with the database's clock, which the mocked clock doesn't move. */
        private void moveToTestClock(String topic) {
            cards(topic).forEach(card -> addedAt(card, now.get()));
        }

        List<Long> cards(String topic) {
            return jdbc.queryForList("""
                select id from cards
                where ? in ('deck-' || deck_id, 'set-' || set_id) and retired_at is null order by id
                """, Long.class, topic);
        }

        List<Map<String, Object>> forecasts(UUID exam) {
            return jdbc
                .queryForList("select * from exam_forecasts where user_id = ? and exam_id = ? order by id", id, exam);
        }

        double stability(long card) {
            return jdbc.queryForObject(
                "select scheduler_state ->> 'stability' from schedules where user_id = ? and card_id = ?",
                Double.class,
                id,
                card);
        }

        void rate(long card) throws Exception {
            rate(card, "GOOD");
        }

        void rate(long card, String value) throws Exception {
            long version = jdbc.queryForObject(
                "select version from schedules where user_id = ? and card_id = ?",
                Long.class,
                id,
                card);
            var rating = Map.of(
                "rating",
                value,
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

        String keepersAndAces(UUID exam) throws Exception {
            return examAces(exam).get("decks")
                .valueStream()
                .map(
                    deck -> "%s %d Keepers %d Aces of %d".formatted(
                        deck.get("id").asString(),
                        deck.get("keepers").asInt(),
                        deck.get("aces").asInt(),
                        deck.get("cards").asInt()))
                .collect(Collectors.joining(", "));
        }

        boolean keepersDueBefore(UUID exam) throws Exception {
            return examAces(exam).get("dueBeforeExam").asBoolean();
        }

        String studyDone(UUID exam) throws Exception {
            var done = examAces(exam).get("studyDone");
            return "%d cards over %d days".formatted(done.get("cards").asInt(), done.get("days").asInt());
        }

        private JsonNode examAces(UUID exam) throws Exception {
            return body(send(get(EXAMS + "/" + exam + "/aces")));
        }

        void setPaused(String topic) {
            long key = Long.parseLong(number(topic));
            if (topic.startsWith("deck-")) {
                jdbc.update("update decks set archived = true where id = ?", key);
            } else {
                jdbc.update("update saved_sets set reviews_paused = true where user_id = ? and set_id = ?", id, key);
            }
        }

        void reviewed(long card, int daysAgo, int daysUntilNextReview) {
            var day = LocalDate.parse(TODAY).minusDays(daysAgo);
            var nextReview = day.plusDays(daysUntilNextReview);
            jdbc.update("""
                insert into review_logs(user_id, card_id, request_id, review_contract, rating, attempt_mode,
                    expected_schedule_version, reviewed_content_version, reviewed_at, local_review_date, scheduler_id,
                    recommended_review_date, next_review_date, schedule_version_after)
                select ?, ?, gen_random_uuid(), 'mvp-1', 'GOOD', 'ANSWERED', count(*), 1, now(), ?, 'test', ?, ?,
                    count(*) + 1
                from review_logs where user_id = ? and card_id = ?
                """, id, card, day, nextReview, nextReview, id, card);
            jdbc.update("""
                update schedules set version = version + 1, last_reviewed_at = now(), last_reviewed_content_version = 1,
                    recommended_review_date = coalesce(recommended_review_date, ?),
                    next_review_date = coalesce(next_review_date, ?)
                where user_id = ? and card_id = ?
                """, nextReview, nextReview, id, card);
        }

        void addedAt(long card, Instant time) {
            jdbc.update("update cards set created_at = ? where id = ?", Timestamp.from(time), card);
        }

        void makeDue(String topic, int cards, String date) {
            for (long card : cards(topic).subList(0, cards)) {
                jdbc.update("""
                    update schedules set version = 1, last_reviewed_at = now(), last_reviewed_content_version = 1,
                        recommended_review_date = cast(? as date), next_review_date = cast(? as date)
                    where user_id = ? and card_id = ?
                    """, date, date, id, card);
            }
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
