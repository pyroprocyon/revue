package com.revue.reviews.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountFixtures;
import com.revue.reviews.domain.DailyQuote;
import com.revue.reviews.domain.DailyReviewScheduler;
import com.revue.reviews.infrastructure.persistence.ExpiredDeckCleanup;
import jakarta.servlet.http.Cookie;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.IntStream;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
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
class AceHttpTests {
    private static final String ACES = "/api/v1/me/aces";
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 16);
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
    void countsCardsWhoseNextReviewIsMonthAway() throws Exception {
        var learner = new Learner();
        long card = learner.cards(learner.deck("Cell Biology", 1)).getFirst();
        LocalDate reviewedOn;
        LocalDate nextReview;
        int daysStudied = 0;
        do {
            assertThat(learner.aces().get("count").asInt()).isZero();
            reviewedOn = DailyReviewScheduler.studyDate(now.get());
            nextReview = learner.rate(card);
            daysStudied++;
            now.set(nextReview.atTime(4, 0).toInstant(ZoneOffset.UTC));
        } while (nextReview.isBefore(reviewedOn.plusDays(30)));

        var aces = learner.aces();
        assertThat(aces.get("count").asInt()).isEqualTo(1);
        assertThat(aces.get("cardsStarted").asInt()).isEqualTo(1);
        assertThat(aces.get("daysStudied").asInt()).isEqualTo(daysStudied);
        assertThat(milestones(aces)).isEqualTo("1 on " + reviewedOn);
    }

    @Test
    void keepsAcesAndTheirFirstDayAfterMisses() throws Exception {
        var learner = new Learner();
        var cards = learner.cards(learner.deck("Cell Biology", 3));
        learner.reviewed(cards.get(0), TODAY.minusDays(60), 29);
        learner.reviewed(cards.get(1), TODAY.minusDays(50), 30);
        learner.reviewed(cards.get(1), TODAY.minusDays(20), 1);
        learner.reviewed(cards.get(1), TODAY.minusDays(19), 45);

        var aces = learner.aces();
        assertThat(aces.get("count").asInt()).isEqualTo(1);
        assertThat(aces.get("cardsStarted").asInt()).isEqualTo(2);
        assertThat(aces.get("daysStudied").asInt()).isEqualTo(4);
        assertThat(milestones(aces)).isEqualTo("1 on " + TODAY.minusDays(50));
        assertThat(milestones(new Learner().aces())).isEmpty();
    }

    @Test
    void everyCountStaysWhenDecksAreDeletedRestoredAndErased() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 11);
        var cards = learner.cards(deck);
        for (long card : cards.subList(0, 10)) {
            learner.reviewed(card, TODAY.minusDays(40), 30);
        }
        learner.reviewed(cards.getFirst(), TODAY.minusDays(5), 60);
        learner.reviewed(cards.getLast(), TODAY.minusDays(40), 3);
        learner.missed(cards.getLast(), TODAY.minusDays(5));
        long keptCard = learner.cards(learner.deck("Ecology", 1)).getFirst();
        learner.reviewed(keptCard, TODAY.minusDays(40), 31);
        String everything = "11 Aces, 12 started, 2 days; 1 on " + TODAY.minusDays(40);
        assertThat(counts(learner.aces())).isEqualTo(everything);
        assertThat(memory(learner.aces())).isEqualTo("1 safe, 11 fading, 11 faded today, 0 waiting");

        final UUID deletion = learner.deleteDeck(deck, "Cell Biology");
        assertThat(counts(learner.aces())).as("in Recently deleted").isEqualTo(everything);
        assertThat(memory(learner.aces())).as("in Recently deleted")
            .isEqualTo("0 safe, 1 fading, 1 faded today, 0 waiting");
        learner.read(post("/api/v1/decks/deletions/" + deletion + "/undo"));
        assertThat(counts(learner.aces())).as("restored").isEqualTo(everything);
        assertThat(memory(learner.aces())).as("restored").isEqualTo("1 safe, 11 fading, 11 faded today, 0 waiting");

        learner.deleteDeck(deck, "Cell Biology");
        endUndoWindows();
        deckCleanup.purgeExpired();
        assertThat(learner.cards(deck)).isEmpty();
        assertThat(counts(learner.aces())).as("erased").isEqualTo(everything);
        assertThat(keptRatings(learner))
            .containsExactly(TODAY.minusDays(40) + ": 11 of 11", TODAY.minusDays(5) + ": 1 of 2");

        learner.reviewed(keptCard, TODAY.minusDays(1), 31);
        assertThat(longestMemory(learner.aces())).as("ten Aces were reached before the cards were erased")
            .isEqualTo("Question 0 after 39");
    }

    @Test
    void addsUpCardsErasedAtDifferentTimes() throws Exception {
        var learner = new Learner();
        for (LocalDate reviewDay : List.of(TODAY.minusDays(40), TODAY.minusDays(40), TODAY)) {
            String deck = learner.deck("Cell Biology", 9);
            for (long card : learner.cards(deck)) {
                learner.reviewed(card, reviewDay, 30);
            }
            learner.deleteDeck(deck, "Cell Biology");
            endUndoWindows();
            deckCleanup.purgeExpired();
            assertThat(learner.cards(deck)).isEmpty();
        }
        assertThat(counts(learner.aces()))
            .isEqualTo("27 Aces, 27 started, 2 days; 1 on " + TODAY.minusDays(40) + ", 25 on " + TODAY);
        assertThat(keptRatings(learner)).containsExactly(TODAY.minusDays(40) + ": 18 of 18", TODAY + ": 9 of 9");
        assertThat(learner.aces().get("memory").isNull()).as("no card is left to study").isTrue();
    }

    @Test
    void erasingOneCardCountsOnlyThatCard() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 2);
        for (long card : learner.cards(deck)) {
            learner.reviewed(card, TODAY.minusDays(5), 30, "HARD", 1);
        }

        learner.deleteFirstCard(deck);
        endUndoWindows();
        deckCleanup.purgeExpired();

        assertThat(learner.cards(deck)).hasSize(1);
        assertThat(counts(learner.aces())).isEqualTo("2 Aces, 2 started, 1 days; 1 on " + TODAY.minusDays(5));
        assertThat(keptRatings(learner)).containsExactly(TODAY.minusDays(5) + ": 0 of 1");
    }

    @Test
    void cardsStartOnTheirManilaDay() throws Exception {
        var learner = new Learner();
        assertThat(learner.aces().get("memory").isNull()).isTrue();
        var cards = learner.cards(learner.deck("Ecology", 2));

        now.set(Instant.parse("2026-12-15T15:59:00Z"));
        learner.rate(cards.get(0));
        now.set(Instant.parse("2026-12-15T16:01:00Z"));
        learner.rate(cards.get(1));

        assertThat(barsOfDays(learner.aces()))
            .isEqualTo("2026-12-15: 1 safe, 0 fading, 0 faded; 2026-12-16: 2 safe, 0 fading, 0 faded");
        assertThat(new Learner().aces().get("memory").isNull()).as("another learner").isTrue();
    }

    @Test
    void rightAnswerRescuesFadingCardAndMissKeepsItFading() throws Exception {
        var learner = new Learner();
        var cards = learner.cards(learner.deck("Ecology", 3));
        learner.reviewed(cards.get(0), TODAY.minusDays(3), 2);
        learner.reviewed(cards.get(1), TODAY.minusDays(3), 2);
        learner.reviewed(cards.get(2), TODAY.minusDays(3), 9);
        assertThat(memory(learner.aces())).isEqualTo("1 safe, 2 fading, 2 faded today, 0 waiting");

        learner.reviewed(cards.get(0), TODAY, 5, "HARD", 1);
        learner.missed(cards.get(1), TODAY);
        assertThat(memory(learner.aces())).isEqualTo("2 safe, 1 fading, 2 faded today, 1 waiting");
        assertThat(barsOfDays(learner.aces())).isEqualTo(
            "2026-12-13: 3 safe, 0 fading, 0 faded; 2026-12-14: 3 safe, 0 fading, 0 faded; "
                + "2026-12-15: 1 safe, 2 fading, 2 faded; 2026-12-16: 2 safe, 1 fading, 2 faded");
        assertThat(learner.aces().get("memory").get("nextFading").asString()).isEqualTo("2026-12-21");
        assertThat(learner.aces().get("memory").get("all").valueStream().map(row -> row.get("length").toString()))
            .as("the units that the page reads")
            .contains("{\"count\":1,\"unit\":\"DAYS\"}", "{\"count\":12,\"unit\":\"MONTHS\"}");
        assertThat(learner.aces().get("quote").get("text").asString()).isEqualTo(DailyQuote.on(TODAY).text());
    }

    @Test
    void fadingCardsWithoutWaitingOnesAreTheCardsTodayAsks() throws Exception {
        var learner = new Learner();
        final String studied = learner.deck("Ecology", 3);
        String paused = learner.deck("Databases", 2);
        final String deleted = learner.deck("Cell Biology", 2);
        long pausedSet = learner.savedReviewerWithOneCard();
        long removedSet = learner.savedReviewerWithOneCard();
        long studiedSet = learner.savedReviewerWithOneCard();
        for (long card : jdbc.queryForList("""
            select c.id from cards c left join decks d on d.id = c.deck_id
            where d.owner_id = ? or c.set_id in (?, ?, ?)
            """, Long.class, learner.id, pausedSet, removedSet, studiedSet)) {
            learner.reviewed(card, TODAY.minusDays(9), 4);
            learner.nextReview(card, TODAY.minusDays(5));
        }
        assertThat(memory(learner.aces())).isEqualTo("0 safe, 10 fading, 10 faded today, 0 waiting");

        jdbc.update("update decks set archived = true where id = ?", Long.parseLong(paused));
        jdbc.update("update saved_sets set reviews_paused = true where set_id = ?", pausedSet);
        learner.send(delete("/api/v1/sets/" + removedSet + "/save"));
        learner.deleteDeck(deleted, "Cell Biology");
        learner.deleteFirstCard(studied);
        assertThat(memory(learner.aces())).isEqualTo("0 safe, 3 fading, 3 faded today, 0 waiting");
        assertThat(learner.read(get("/api/v1/cards/due?summaryOnly=true")).get("dueCards").asInt()).isEqualTo(3);

        jdbc.update("update decks set archived = false where id = ?", Long.parseLong(paused));
        assertThat(memory(learner.aces())).as("resumed").isEqualTo("0 safe, 5 fading, 5 faded today, 0 waiting");
    }

    @ParameterizedTest
    @CsvSource({"14, '', false, false, false", "15, week, true, false, false", "31, 'week, month', true, false, false",
        "38, 'week, month', true, true, false", "366, 'week, month, year', true, true, false",
        "373, 'week, month, year', true, true, true"})
    void offersTimesAndComparisonsOnceTheHistoryIsLongEnough(
        int days,
        String times,
        boolean comparesWeek,
        boolean comparesMonth,
        boolean comparesYear) throws Exception {
        var learner = new Learner();
        learner.reviewed(learner.cards(learner.deck("Ecology", 1)).getFirst(), TODAY.minusDays(days - 1L), 400);

        var memory = learner.aces().get("memory");
        var offered = List.of("week", "month", "year").stream().filter(time -> !memory.get(time).isNull()).toList();
        assertThat(String.join(", ", offered)).isEqualTo(times);
        var compares = Map.of("week", comparesWeek, "month", comparesMonth, "year", comparesYear);
        assertThat(offered).allSatisfy(
            time -> assertThat(memory.get(time).get("safeBefore").isNull()).isNotEqualTo(compares.get(time)));
    }

    @Test
    void listsTheLearnersExamsUpToToday() throws Exception {
        var learner = new Learner();
        assertThat(learner.aces().get("exams")).isEmpty();
        learner.savedExam("Finals", TODAY.plusDays(1));
        learner.savedExam("Quiz 2", TODAY);
        learner.savedExam("Midterms", TODAY.minusDays(30));
        new Learner().savedExam("Another learner's exam", TODAY.minusDays(1));

        assertThat(learner.aces().get("exams")).hasToString("""
            [{"name":"Midterms","date":"2026-11-16"},{"name":"Quiz 2","date":"2026-12-16"}]""");
    }

    @Test
    void neverCountsFewerAcesThanAnOlderMilestone() throws Exception {
        var learner = new Learner();
        jdbc.update(
            "insert into ace_milestones(user_id, aces, reached_on) values (?, 1, ?), (?, 10, ?)",
            learner.id,
            TODAY.minusDays(90),
            learner.id,
            TODAY.minusDays(80));
        learner.reviewed(learner.cards(learner.deck("Ecology", 1)).getFirst(), TODAY, 30);

        assertThat(counts(learner.aces())).isEqualTo("10 Aces, 10 started, 1 days; 1 on " + TODAY.minusDays(90));
    }

    @Test
    void anOlderMilestoneCountsForEachOneUpToIt() throws Exception {
        var learner = new Learner();
        jdbc.update(
            "insert into ace_milestones(user_id, aces, reached_on) values (?, 50, ?), (?, 250, ?)",
            learner.id,
            TODAY.minusDays(90),
            learner.id,
            TODAY.minusDays(80));

        assertThat(counts(learner.aces())).isEqualTo(
            "250 Aces, 250 started, 0 days; 1 on " + TODAY.minusDays(90) + ", 25 on " + TODAY.minusDays(90)
                + ", 100 on " + TODAY.minusDays(80));
    }

    @Test
    void keepsTheEarliestDayOfEachMilestone() throws Exception {
        var learner = new Learner();
        jdbc.update("insert into ace_milestones(user_id, aces, reached_on) values (?, 1, ?)", learner.id, TODAY);
        learner.reviewed(learner.cards(learner.deck("Ecology", 1)).getFirst(), TODAY.minusDays(5), 30);

        assertThat(milestones(learner.aces())).isEqualTo("1 on " + TODAY.minusDays(5));
    }

    @Test
    void theQueensDayStaysAfterItsLastCardIsErased() throws Exception {
        var learner = new Learner();
        jdbc.update("""
            insert into kept_card_counts(user_id, day, started, aces) values (?, ?, 3999, 3999)
            """, learner.id, TODAY.minusDays(200));
        String deck = learner.deck("Databases", 1);
        assertThat(milestones(learner.aces())).endsWith("2500 on " + TODAY.minusDays(200));

        learner.reviewed(learner.cards(deck).getFirst(), TODAY.minusDays(3), 30);
        String queensDay = "4000 on " + TODAY.minusDays(3);
        assertThat(milestones(learner.aces())).endsWith(queensDay);

        learner.deleteDeck(deck, "Databases");
        endUndoWindows();
        deckCleanup.purgeExpired();
        assertThat(learner.cards(deck)).isEmpty();
        assertThat(milestones(learner.aces())).endsWith(queensDay);
    }

    @Test
    void countsTheAcesThatRestForThirtyDaysOrMoreFromToday() throws Exception {
        var learner = new Learner();
        assertThat(learner.aces().get("resting").asInt()).isZero();

        var cards = learner.cards(learner.deck("Cell Biology", 4));
        learner.nextReview(cards.get(0), TODAY.plusDays(29));
        learner.nextReview(cards.get(1), TODAY.plusDays(30));
        learner.nextReview(cards.get(2), TODAY.plusDays(90));
        assertThat(learner.aces().get("resting").asInt()).isEqualTo(2);

        now.set(TODAY.plusDays(1).atTime(4, 0).toInstant(ZoneOffset.UTC));
        assertThat(learner.aces().get("resting").asInt()).as("a day later").isEqualTo(1);
        assertThat(new Learner().aces().get("resting").asInt()).as("another learner").isZero();
    }

    @Test
    void leavesOutRestingCardsThatRevueNoLongerAsks() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 2);
        String deletedDeck = learner.deck("Ecology", 1);
        long set = learner.savedReviewerWithOneCard();
        for (long card : jdbc.queryForList(
            "select id from cards where deck_id in (?, ?) or set_id = ?",
            Long.class,
            Long.parseLong(deck),
            Long.parseLong(deletedDeck),
            set)) {
            learner.nextReview(card, TODAY.plusDays(40));
        }
        assertThat(learner.aces().get("resting").asInt()).isEqualTo(4);

        jdbc.update("update decks set archived = true where id = ?", Long.parseLong(deck));
        jdbc.update("update saved_sets set reviews_paused = true where set_id = ?", set);
        assertThat(learner.aces().get("resting").asInt()).as("paused reviews still rest").isEqualTo(4);

        learner.deleteDeck(deletedDeck, "Ecology");
        assertThat(learner.aces().get("resting").asInt()).as("a deck in Recently deleted").isEqualTo(3);

        learner.deleteFirstCard(deck);
        assertThat(learner.aces().get("resting").asInt()).as("a card in Recently deleted").isEqualTo(2);

        learner.send(delete("/api/v1/sets/" + set + "/save"));
        assertThat(learner.aces().get("resting").asInt()).as("a reviewer removed from Library").isEqualTo(1);
    }

    @Test
    void showsTheJokerWithManyMissesAndLongGap() throws Exception {
        var learner = new Learner();
        assertThat(learner.aces().get("jokersCaught").asInt()).isZero();
        assertThat(learner.aces().get("bestJoker").isNull()).isTrue();
        assertThat(longestMemory(learner.aces())).isNull();

        var cards = learner.cards(learner.deck("Databases", 5));
        for (int daysAgo : List.of(60, 59, 58)) {
            learner.missed(cards.get(0), TODAY.minusDays(daysAgo));
        }
        learner.reviewed(cards.get(0), TODAY.minusDays(57), 20);
        learner.reviewed(cards.get(0), TODAY.minusDays(37), 30);
        learner.missed(cards.get(1), TODAY.minusDays(50));
        learner.reviewed(cards.get(1), TODAY.minusDays(10), 30);
        learner.missed(cards.get(2), TODAY.minusDays(5));
        learner.reviewed(cards.get(3), TODAY.minusDays(90), 30);
        learner.reviewed(cards.get(3), TODAY.minusDays(20), 30);
        learner.reviewed(cards.get(4), TODAY, 3);

        var aces = learner.aces();
        assertThat(aces.get("jokersCaught").asInt()).isEqualTo(2);
        assertThat(longestMemory(aces)).isNull();

        learner.reachTenAces();
        assertThat(longestMemory(learner.aces())).isEqualTo("Question 3 after 70");
        assertThat(bestJoker(aces)).isEqualTo("Question 0 missed 3, caught " + TODAY.minusDays(37) + " after 20");
    }

    @Test
    void countsJokersOnlyOnLaterDays() throws Exception {
        var learner = new Learner();
        long card = learner.cards(learner.deck("Databases", 1)).getFirst();
        learner.missed(card, TODAY.minusDays(4));
        learner.reviewed(card, TODAY.minusDays(4), 4);
        assertThat(learner.aces().get("cardsMissed").asInt()).isEqualTo(1);
        assertThat(learner.aces().get("jokersCaught").asInt()).isZero();
        assertThat(learner.aces().get("bestJoker").isNull()).isTrue();

        learner.reviewed(card, TODAY, 10);
        assertThat(learner.aces().get("cardsMissed").asInt()).as("a caught Joker stays a missed card").isEqualTo(1);
        assertThat(learner.aces().get("jokersCaught").asInt()).isEqualTo(1);
        assertThat(bestJoker(learner.aces())).isEqualTo("Question 0 missed 1, caught " + TODAY + " after 4");
    }

    @Test
    void leavesOutJokersThatWereMissedAgainEditedOrDeleted() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Databases", 3);
        var cards = learner.cards(deck);
        learner.missed(cards.get(0), TODAY.minusDays(60));
        learner.reviewed(cards.get(0), TODAY.minusDays(20), 10);
        learner.missed(cards.get(0), TODAY.minusDays(10));
        learner.missed(cards.get(1), TODAY.minusDays(40));
        learner.reviewed(cards.get(1), TODAY.minusDays(30), 10, "GOOD", 2);
        jdbc.update("update cards set content_version = 2 where id = ?", cards.get(1));
        assertThat(learner.aces().get("jokersCaught").asInt()).isEqualTo(1);
        assertThat(learner.aces().get("bestJoker").isNull()).isTrue();

        assertThat(learner.aces().get("cardsMissed").asInt()).as("a card missed twice counts once").isEqualTo(2);

        learner.missed(cards.get(2), TODAY.minusDays(9));
        learner.reviewed(cards.get(2), TODAY.minusDays(7), 10);
        assertThat(bestJoker(learner.aces()))
            .isEqualTo("Question 2 missed 1, caught " + TODAY.minusDays(7) + " after 2");

        learner.deleteDeck(deck, "Databases");
        assertThat(learner.aces().get("cardsMissed").asInt()).isZero();
        assertThat(learner.aces().get("jokersCaught").asInt()).isZero();
        assertThat(learner.aces().get("bestJoker").isNull()).isTrue();
        assertThat(longestMemory(learner.aces())).isNull();
    }

    @Test
    void picksTheLongestMemoryThatStillHolds() throws Exception {
        var learner = new Learner();
        var cards = learner.cards(learner.deck("Databases", 4));
        learner.reviewed(cards.get(0), TODAY.minusDays(100), 30);
        learner.reviewed(cards.get(0), TODAY.minusDays(10), 30);
        learner.missed(cards.get(0), TODAY.minusDays(5));
        learner.reviewed(cards.get(1), TODAY.minusDays(90), 30);
        learner.reviewed(cards.get(1), TODAY.minusDays(10), 30);
        jdbc.update("update cards set content_version = 2 where id = ?", cards.get(1));
        learner.reviewed(cards.get(2), TODAY.minusDays(80), 30);
        learner.missed(cards.get(2), TODAY.minusDays(10));
        learner.reachTenAces();
        assertThat(longestMemory(learner.aces())).isNull();

        learner.reviewed(cards.get(3), TODAY.minusDays(40), 30);
        learner.reviewed(cards.get(3), TODAY.minusDays(20), 3);
        learner.reviewed(cards.get(3), TODAY.minusDays(17), 30);
        assertThat(longestMemory(learner.aces())).isEqualTo("Question 3 after 20");
    }

    @Test
    void neverShowsTheSameCardAsJokerAndLongestMemory() throws Exception {
        var learner = new Learner();
        learner.reachTenAces();
        var cards = learner.cards(learner.deck("Databases", 2));
        learner.missed(cards.get(0), TODAY.minusDays(60));
        learner.reviewed(cards.get(0), TODAY.minusDays(10), 10);
        assertThat(bestJoker(learner.aces())).startsWith("Question 0");
        assertThat(longestMemory(learner.aces())).isNull();

        learner.missed(cards.get(1), TODAY.minusDays(9));
        learner.reviewed(cards.get(1), TODAY.minusDays(7), 10);
        assertThat(bestJoker(learner.aces())).startsWith("Question 1");
        assertThat(longestMemory(learner.aces())).isEqualTo("Question 0 after 50");
    }

    @Test
    void showsTheBestJokerWhileTheLongestMemoryWaitsForTenAces() throws Exception {
        var learner = new Learner();
        var cards = learner.cards(learner.deck("Databases", 2));
        learner.missed(cards.get(0), TODAY.minusDays(60));
        learner.reviewed(cards.get(0), TODAY.minusDays(10), 10);
        learner.missed(cards.get(1), TODAY.minusDays(9));
        learner.reviewed(cards.get(1), TODAY.minusDays(7), 10);
        assertThat(bestJoker(learner.aces())).startsWith("Question 0");
        assertThat(longestMemory(learner.aces())).isNull();
    }

    @ParameterizedTest
    @CsvSource({"29, true", "30, false"})
    void expectsTheFirstAceForThirtyDaysAfterTheFirstReview(int daysSinceFirstReview, boolean expected)
        throws Exception {
        var learner = new Learner();
        assertThat(learner.aces().get("firstAceExpected").asBoolean()).isTrue();

        long card = learner.cards(learner.deck("Ecology", 1)).getFirst();
        learner.reviewed(card, TODAY.minusDays(daysSinceFirstReview), 3);
        assertThat(learner.aces().get("firstAceExpected").asBoolean()).isEqualTo(expected);
    }

    @Test
    void topicSummaryTellsWhatTodayAddedToTheDeckAndToAllAces() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Cell Biology", 5);
        var cards = learner.cards(deck);
        learner.reviewed(cards.get(0), TODAY.minusDays(20), 7);
        learner.reviewed(cards.get(0), TODAY, 1);
        learner.reviewed(cards.get(1), TODAY.minusDays(20), 29);
        learner.reviewed(cards.get(1), TODAY, 30);
        learner.reviewed(cards.get(2), TODAY, 7);
        learner.reviewed(cards.get(3), TODAY, 6);
        learner.reviewed(learner.cards(learner.deck("Ecology", 1)).getFirst(), TODAY.minusDays(3), 30);

        assertThat(learner.progress("deck-" + deck))
            .isEqualTo("2026-12-16: 3 Keepers, 2 before, 1 Aces, 0 before, of 5; 2 Aces in all, 1 before");
        assertThat(new Learner().progress("deck-" + deck))
            .isEqualTo("2026-12-16: 0 Keepers, 0 before, 0 Aces, 0 before, of 0; 0 Aces in all, 0 before");
    }

    @Test
    void topicSummaryCountsErasedAcesAndLeavesDeletedCardsOutOfTheDeck() throws Exception {
        var learner = new Learner();
        String deck = learner.deck("Databases", 3);
        var cards = learner.cards(deck);
        cards.forEach(card -> learner.reviewed(card, TODAY.minusDays(1), 30));
        learner.deleteFirstCard(deck);
        assertThat(learner.progress("deck-" + deck))
            .isEqualTo("2026-12-16: 2 Keepers, 2 before, 2 Aces, 2 before, of 2; 3 Aces in all, 3 before");

        endUndoWindows();
        deckCleanup.purgeExpired();
        assertThat(learner.progress("deck-" + deck))
            .isEqualTo("2026-12-17: 2 Keepers, 2 before, 2 Aces, 2 before, of 2; 3 Aces in all, 3 before");

        jdbc.update("insert into ace_milestones(user_id, aces, reached_on) values (?, 25, ?)", learner.id, TODAY);
        assertThat(learner.progress("deck-" + deck)).endsWith("25 Aces in all, 25 before");
    }

    @Test
    void savedReviewerCountsItsActiveCardsUntilTheLearnerPausesIt() throws Exception {
        var learner = new Learner();
        long set = learner.savedReviewerWithOneCard();
        jdbc.update("""
            insert into cards(set_id, content_key, position, question, answer, retired_at, created_at, updated_at)
            values (?, 'retired', 2, 'Question', 'Answer', now(), now(), now())
            """, set);
        for (long card : jdbc.queryForList("select id from cards where set_id = ?", Long.class, set)) {
            learner.reviewed(card, TODAY, 7);
        }
        assertThat(learner.progress("set-" + set)).contains("1 Keepers, 0 before").contains("of 1;");

        jdbc.update("update saved_sets set reviews_paused = true where set_id = ?", set);
        assertThat(learner.progress("set-" + set)).contains("0 Keepers, 0 before").contains("of 0;");
    }

    @Test
    void onlyTopicSummariesHaveProgress() throws Exception {
        var learner = new Learner();
        String topic = "deck-" + learner.deck("Ecology", 1);
        for (String queue : List.of("?summaryOnly=true", "?topic=" + topic)) {
            assertThat(learner.read(get("/api/v1/cards/due" + queue)).get("progress").isNull()).isTrue();
        }
    }

    @Test
    void signedOutReadersGetNoAces() throws Exception {
        assertThat(mvc.perform(get(ACES)).andReturn().getResponse().getStatus()).isEqualTo(401);
    }

    private void endUndoWindows() {
        now.updateAndGet(time -> time.plus(Duration.ofHours(25)));
    }

    private static String bestJoker(JsonNode aces) {
        var joker = aces.get("bestJoker");
        return joker.get("question").asString() + " missed " + joker.get("timesMissed").asInt() + ", caught "
            + joker.get("caughtOn").asString() + " after " + joker.get("daysBetweenReviews").asInt();
    }

    private static @Nullable String longestMemory(JsonNode aces) {
        var memory = aces.get("longestMemory");
        return memory.isNull() ? null : memory.get("question").asString() + " after " + memory.get("days").asInt();
    }

    private static String counts(JsonNode aces) {
        return aces.get("count").asInt() + " Aces, " + aces.get("cardsStarted").asInt() + " started, "
            + aces.get("daysStudied").asInt() + " days; " + milestones(aces);
    }

    private static String memory(JsonNode aces) {
        var memory = aces.get("memory");
        return bar(memory.get("today")) + " today, " + memory.get("waiting").asInt() + " waiting";
    }

    private static String barsOfDays(JsonNode aces) {
        return String.join(
            "; ",
            aces.get("memory")
                .get("all")
                .get(0)
                .get("bars")
                .valueStream()
                .map(bar -> bar.get("start").asString() + ": " + bar(bar))
                .toList());
    }

    private static String bar(JsonNode bar) {
        int fading = bar.get("fading").asInt();
        return (bar.get("started").asInt() - fading) + " safe, " + fading + " fading, " + bar.get("faded").asInt()
            + " faded";
    }

    private List<String> keptRatings(Learner learner) {
        return jdbc.queryForList("""
            select day || ': ' || good_or_easy || ' of ' || ratings from kept_card_counts
            where user_id = ? order by day
            """, String.class, learner.id);
    }

    private static String milestones(JsonNode aces) {
        return String.join(
            ", ",
            aces.get("milestones")
                .valueStream()
                .map(milestone -> milestone.get("aces").asInt() + " on " + milestone.get("reachedOn").asString())
                .toList());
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
            read(get("/api/v1/me")).get("username").asString());

        Learner() throws Exception {
        }

        JsonNode read(MockHttpServletRequestBuilder request) throws Exception {
            return json.readTree(send(request).getResponse().getContentAsString());
        }

        MvcResult send(MockHttpServletRequestBuilder request) throws Exception {
            MvcResult result = mvc.perform(request.cookie(session, csrf).header("X-XSRF-TOKEN", csrf.getValue()))
                .andReturn();
            assertThat(result.getResponse().getStatus()).isBetween(200, 299);
            return result;
        }

        JsonNode aces() throws Exception {
            return read(get(ACES));
        }

        String progress(String topic) throws Exception {
            var progress = read(get("/api/v1/cards/due?summaryOnly=true&topic=" + topic)).get("progress");
            return progress.get("today").asString() + ": " + progress.get("keepers").asInt() + " Keepers, "
                + progress.get("keepersBeforeToday").asInt() + " before, " + progress.get("aces").asInt() + " Aces, "
                + progress.get("acesBeforeToday").asInt() + " before, of " + progress.get("cards").asInt() + "; "
                + progress.get("allAces").asInt() + " Aces in all, " + progress.get("allAcesBeforeToday").asInt()
                + " before";
        }

        String deck(String title, int cards) throws Exception {
            String deck = read(
                post("/api/v1/decks").contentType("application/json")
                    .content(json.writeValueAsString(Map.of("title", title))))
                .get("id")
                .asString();
            var drafts = IntStream.range(0, cards)
                .mapToObj(number -> Map.of("question", "Question " + number, "answer", "Answer"))
                .toList();
            read(
                post("/api/v1/decks/" + deck + "/import").contentType("application/json")
                    .header("Idempotency-Key", UUID.randomUUID())
                    .content(json.writeValueAsString(Map.of("cards", drafts))));
            return deck;
        }

        List<Long> cards(String deck) {
            return jdbc
                .queryForList("select id from cards where deck_id = ? order by id", Long.class, Long.parseLong(deck));
        }

        UUID deleteDeck(String deck, String title) throws Exception {
            UUID deletion = UUID.randomUUID();
            var selection = Map.of("id", deck, "title", title, "archived", false);
            read(
                post("/api/v1/decks/deletions").contentType("application/json")
                    .header("Idempotency-Key", deletion)
                    .content(json.writeValueAsString(Map.of("action", "DELETE", "decks", List.of(selection)))));
            return deletion;
        }

        void deleteFirstCard(String deck) throws Exception {
            var card = read(get("/api/v1/decks/" + deck + "/cards")).get("items").get(0);
            read(
                post("/api/v1/decks/" + deck + "/cards/deletions").contentType("application/json")
                    .header("Idempotency-Key", UUID.randomUUID())
                    .content(json.writeValueAsString(Map.of("cards", List.of(card)))));
        }

        long savedReviewerWithOneCard() throws Exception {
            long set = jdbc.queryForObject(
                """
                    insert into sets(set_key, title, description, publisher_name, subject, save_allowed, created_at, updated_at)
                    values (?, 'General Biology Reviewer', '', 'Revue', 'Biology', true, now(), now()) returning id
                    """,
                Long.class,
                UUID.randomUUID().toString());
            jdbc.update("""
                insert into cards(set_id, content_key, position, question, answer, created_at, updated_at)
                values (?, gen_random_uuid(), 1, 'Question', 'Answer', now(), now())
                """, set);
            send(post("/api/v1/sets/" + set + "/save"));
            return set;
        }

        void savedExam(String name, LocalDate date) {
            jdbc.update("""
                insert into exam_dates(user_id, id, name, exam_date, exam_type, created_at, updated_at)
                values (?, gen_random_uuid(), ?, ?, 'EXAM', now(), now())
                """, id, name, date);
        }

        void nextReview(long card, LocalDate day) {
            jdbc.update("""
                insert into schedules(user_id, card_id, scheduler_id, scheduler_state, recommended_review_date,
                    next_review_date, last_reviewed_at, last_reviewed_content_version, version)
                values (?, ?, 'test', '{}', ?, ?, now(), 1, 1)
                on conflict (user_id, card_id) do update set recommended_review_date = excluded.recommended_review_date,
                    next_review_date = excluded.next_review_date, last_reviewed_at = excluded.last_reviewed_at,
                    last_reviewed_content_version = excluded.last_reviewed_content_version, version = excluded.version
                """, id, card, day, day);
        }

        LocalDate rate(long card) throws Exception {
            read(get("/api/v1/cards/due"));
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
            var saved = read(
                post("/api/v1/reviews/" + card).contentType("application/json")
                    .content(json.writeValueAsString(rating)));
            return LocalDate.parse(saved.get("nextReviewDate").asString());
        }

        void reachTenAces() throws Exception {
            for (long card : cards(deck("Ten Aces", 10))) {
                reviewed(card, TODAY.minusDays(3), 30);
            }
        }

        void missed(long card, LocalDate day) {
            reviewed(card, day, 1, "AGAIN", 1);
        }

        void reviewed(long card, LocalDate day, int daysUntilNextReview) {
            reviewed(card, day, daysUntilNextReview, "GOOD", 1);
        }

        void reviewed(long card, LocalDate day, int daysUntilNextReview, String rating, int contentVersion) {
            int version = jdbc.queryForObject(
                "select count(*) from review_logs where user_id = ? and card_id = ?",
                Integer.class,
                id,
                card);
            var nextReview = day.plusDays(daysUntilNextReview);
            jdbc.update("""
                insert into review_logs(user_id, card_id, request_id, review_contract, rating, attempt_mode,
                    expected_schedule_version, reviewed_content_version, reviewed_at, local_review_date, scheduler_id,
                    recommended_review_date, next_review_date, schedule_version_after)
                values (?, ?, gen_random_uuid(), 'mvp-1', ?, 'ANSWERED', ?, ?, now(), ?, 'test', ?, ?, ?)
                """, id, card, rating, version, contentVersion, day, nextReview, nextReview, version + 1);
        }
    }
}
