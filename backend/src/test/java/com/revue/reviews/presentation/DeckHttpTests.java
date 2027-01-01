package com.revue.reviews.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountFixtures;
import com.revue.reviews.application.DeckService;
import com.revue.reviews.application.DeckStore;
import com.revue.reviews.domain.CardText;
import com.revue.reviews.domain.DeckTitle;
import com.revue.reviews.infrastructure.persistence.ExpiredDeckCleanup;
import jakarta.servlet.http.Cookie;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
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
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(properties = "revue.content.publish=false")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
@ExtendWith(OutputCaptureExtension.class)
class DeckHttpTests {
    private static final Duration RECOVERY_WINDOW = Duration.ofHours(24);
    private static final String PRIVATE_TEXT = "private-deck-content-sentinel";
    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    DeckStore store;
    @Autowired
    ExpiredDeckCleanup cleanup;
    @Autowired
    PlatformTransactionManager transactions;
    @MockitoBean
    Clock clock;
    private final JsonMapper json = JsonMapper.builder().build();
    private final AtomicReference<Instant> now = new AtomicReference<>();

    @BeforeEach
    void setTime() {
        now.set(Instant.parse("2026-11-16T04:00:00Z"));
        when(clock.instant()).thenAnswer(_ -> now.get());
    }

    @Test
    void bulkDeckActionsAreAtomicOwnerScopedAndPreservePauseProgress(CapturedOutput output) throws Exception {
        var owner = new Browser();
        var other = new Browser();
        var first = owner.createDeck("First batch deck");
        final var second = owner.createDeck("Second batch deck");
        final var foreign = other.createDeck("Other learner's deck");
        final long ratedCard = owner.addRatedCard(first, PRIVATE_TEXT);
        String bulkPath = "/api/v1/decks/bulk";
        var selected = body(owner.send(get("/api/v1/decks"))).get("items");
        var mixed = List.of(selected.get(0), body(other.send(get("/api/v1/decks"))).at("/items/0"));

        for (String action : List.of("PAUSE", "RESUME", "DELETE")) {
            assertThat(owner.send(post(bulkPath), Map.of("decks", mixed, "action", action)).getResponse().getStatus())
                .isEqualTo(404);
        }
        assertThat(body(owner.send(get(first + "/cards"))).at("/deck/archived").asBoolean()).isFalse();
        assertThat(StructuredEvents.named(output, "deck.archived")).isEmpty();
        assertThat(StructuredEvents.named(output, "deck.deleted")).isEmpty();
        var duplicate = Map.of("decks", List.of(selected.get(0), selected.get(0)), "action", "DELETE");
        assertThat(owner.send(post(bulkPath), duplicate).getResponse().getStatus()).isEqualTo(422);

        for (String action : List.of("PAUSE", "PAUSE", "RESUME")) {
            var request = Map.of("decks", body(owner.send(get("/api/v1/decks"))).get("items"), "action", action);
            assertThat(owner.send(post(bulkPath), request).getResponse().getStatus()).isEqualTo(204);
            boolean paused = action.equals("PAUSE");
            assertThat(body(owner.send(get(first + "/cards"))).at("/deck/archived").asBoolean()).isEqualTo(paused);
            assertThat(body(owner.send(get(second + "/cards"))).at("/deck/archived").asBoolean()).isEqualTo(paused);
            assertThat(
                jdbc.queryForObject("select count(*) from review_logs where card_id = ?", Integer.class, ratedCard))
                .isEqualTo(1);
        }
        assertThat(StructuredEvents.named(output, "deck.archived")).hasSize(2);
        assertThat(StructuredEvents.named(output, "deck.restored")).hasSize(2);

        var deletion = Map.of("decks", selected, "action", "DELETE");
        assertThat(owner.send(post(bulkPath), deletion).getResponse().getStatus()).isEqualTo(204);
        assertThat(owner.send(post(bulkPath), deletion).getResponse().getStatus()).isEqualTo(404);
        assertThat(body(owner.send(get("/api/v1/decks"))).get("items").isEmpty()).isTrue();
        assertThat(other.send(get(foreign + "/cards")).getResponse().getStatus()).isEqualTo(200);
        assertThat(rowsFor("review_logs", ratedCard)).isEqualTo(1);
        assertThat(StructuredEvents.named(output, "deck.deletion_scheduled")).hasSize(2);
        now.updateAndGet(time -> time.plus(RECOVERY_WINDOW));
        cleanup.purgeExpired();
        assertThat(rowsFor("review_logs", ratedCard)).isZero();
        assertThat(
            StructuredEvents.named(output, "deck.deleted")
                .stream()
                .filter(event -> owner.id.toString().equals(event.at("/actor/id").asString())))
            .hasSize(2);
        assertThat(output.getAll()).doesNotContain(PRIVATE_TEXT);
    }

    @Test
    void bulkDeleteRollsBackEarlierDecksAndEventsWhenLaterDeleteFails(CapturedOutput output) throws Exception {
        var owner = new Browser();
        var first = owner.createDeck("First rollback deck");
        var second = owner.createDeck("Blocked rollback deck");
        final long ratedCard = owner.addRatedCard(first, "Question retained after rollback");
        var selected = body(owner.send(get("/api/v1/decks"))).get("items");
        jdbc.execute("create table test_bulk_delete_guard (deck_id bigint references decks(id))");
        try {
            long blockedDeck = Long.parseLong(second.substring(second.lastIndexOf('/') + 1));
            jdbc.update("insert into test_bulk_delete_guard values (?)", blockedDeck);
            assertThat(
                owner.send(post("/api/v1/decks/bulk"), Map.of("decks", selected, "action", "DELETE"))
                    .getResponse()
                    .getStatus())
                .isEqualTo(204);
            now.updateAndGet(time -> time.plus(RECOVERY_WINDOW));
            cleanup.purgeExpired();
            assertThat(body(owner.send(get("/api/v1/decks"))).get("items").isEmpty()).isTrue();
            assertThat(jdbc.queryForObject("select count(*) from decks where owner_id = ?", Integer.class, owner.id))
                .isEqualTo(2);
            assertThat(
                jdbc.queryForObject(
                    "select count(*) from deck_deletions where owner_id = ? and purged_at is null",
                    Integer.class,
                    owner.id))
                .isEqualTo(1);
            assertThat(
                jdbc.queryForObject("select count(*) from review_logs where card_id = ?", Integer.class, ratedCard))
                .isEqualTo(1);
            assertThat(StructuredEvents.named(output, "deck.deleted")).isEmpty();
        } finally {
            jdbc.execute("drop table test_bulk_delete_guard");
        }
    }

    @Test
    void undoRestoresTheExactBulkDecksCardsSchedulesAndHistory() throws Exception {
        var owner = new Browser();
        final var other = new Browser();
        var first = owner.createDeck("Biology");
        var second = owner.createDeck("Chemistry");
        final long card = owner.addRatedCard(first, "Cell structure");
        owner.addRatedCard(second, "Chemical reaction");
        assertThat(owner.send(put(second + "/archive")).getResponse().getStatus()).isEqualTo(204);
        final var beforeFirst = body(owner.send(get(first + "/cards")));
        final var beforeSecond = body(owner.send(get(second + "/cards")));
        var selection = body(owner.send(get("/api/v1/decks"))).get("items");
        var request = Map.of("decks", selection, "action", "DELETE");
        var key = UUID.randomUUID();
        final String undo = "/api/v1/decks/deletions/" + key + "/undo";
        var saved = body(owner.send(post("/api/v1/decks/deletions").header("Idempotency-Key", key), request));

        assertThat(Instant.parse(saved.at("/deletion/undoUntil").asString()))
            .isEqualTo(now.get().plus(RECOVERY_WINDOW));
        assertThat(other.send(post(undo)).getResponse().getStatus()).isEqualTo(404);
        assertThat(owner.send(get(first + "/cards")).getResponse().getStatus()).isEqualTo(404);
        assertThat(owner.send(put(second + "/archive")).getResponse().getStatus()).isEqualTo(404);
        assertThat(owner.send(delete("/api/v1/cards/" + card)).getResponse().getStatus()).isEqualTo(404);
        assertThat(owner.rate(card, 1).getResponse().getStatus()).isEqualTo(404);
        assertThat(body(owner.send(get("/api/v1/cards/due"))).get("totalCards").asInt()).isZero();
        assertThat(body(owner.send(get("/api/v1/decks"))).at("/undoableDeletions/0")).isEqualTo(saved.get("deletion"));
        assertThat(body(owner.send(post("/api/v1/decks/deletions").header("Idempotency-Key", key), request)))
            .isEqualTo(saved);

        now.updateAndGet(time -> time.plusSeconds(59));
        assertThat(body(owner.send(post(undo))).get("items")).isEqualTo(selection);
        assertThat(body(owner.send(get(first + "/cards")))).isEqualTo(beforeFirst);
        assertThat(body(owner.send(get(second + "/cards")))).isEqualTo(beforeSecond);
        assertThat(rowsFor("review_logs", card)).isEqualTo(1);
        now.updateAndGet(time -> time.plus(RECOVERY_WINDOW));
        cleanup.purgeExpired();
        assertThat(body(owner.send(post(undo))).get("items")).isEqualTo(selection);
        assertThat(
            body(owner.send(post("/api/v1/decks/deletions").header("Idempotency-Key", key), request))
                .at("/deletion/restored")
                .asBoolean())
            .isTrue();
        assertThat(body(owner.send(get("/api/v1/decks"))).get("items")).isEqualTo(selection);
    }

    @Test
    void selectedDeckRestoreKeepsTheRestOfTheBatchUntilItsOriginalDeadline() throws Exception {
        final var owner = new Browser();
        final var other = new Browser();
        final var restoredDeck = owner.createDeck("Biology");
        final var remainingDeck = owner.createDeck("Chemistry");
        final var restoredCard = owner.addRatedCard(restoredDeck, "Cell structure");
        final var remainingCard = owner.addRatedCard(remainingDeck, "Chemical reaction");
        final var selection = body(owner.send(get("/api/v1/decks"))).get("items");
        final var key = UUID.randomUUID();
        final var path = "/api/v1/decks/deletions";
        final var batch = path + "/" + key;
        final var delete = body(
            owner.send(post(path).header("Idempotency-Key", key), Map.of("decks", selection, "action", "DELETE")));
        final var deadline = delete.at("/deletion/undoUntil");
        final var intended = Map.of("ids", List.of(selection.get(0).get("id").asString()));

        now.updateAndGet(time -> time.plus(Duration.ofHours(23)));
        assertThat(owner.send(get(batch + "/items")).getResponse().getStatus()).isEqualTo(200);
        assertThat(body(owner.send(get(batch + "/items"))).get("items").size()).isEqualTo(2);
        assertThat(other.send(post(batch + "/restore"), intended).getResponse().getStatus()).isEqualTo(404);

        final var result = owner.send(post(batch + "/restore"), intended);
        assertThat(result.getResponse().getStatus()).isEqualTo(200);
        assertThat(body(result).get("items").size()).isEqualTo(1);
        assertThat(body(owner.send(post(batch + "/restore"), intended))).isEqualTo(body(result));
        final var remaining = body(owner.send(get(path))).at("/decks/0");
        assertThat(remaining.get("deckCount").asInt()).isEqualTo(1);
        assertThat(remaining.get("firstTitle").asString()).isEqualTo("Chemistry");
        assertThat(remaining.get("undoUntil")).isEqualTo(deadline);
        final var replayedDelete = body(
            owner.send(post(path).header("Idempotency-Key", key), Map.of("decks", selection, "action", "DELETE")));
        assertThat(replayedDelete.at("/deletion/deckIds/0")).isEqualTo(remaining.get("firstId"));
        assertThat(replayedDelete.at("/deletion/deckIds").size()).isEqualTo(1);
        assertThat(owner.send(get(restoredDeck + "/cards")).getResponse().getStatus()).isEqualTo(200);
        assertThat(owner.send(get(remainingDeck + "/cards")).getResponse().getStatus()).isEqualTo(404);
        assertThat(rowsFor("review_logs", restoredCard)).isEqualTo(1);
        assertThat(rowsFor("schedules", restoredCard)).isEqualTo(1);

        now.updateAndGet(time -> time.plus(Duration.ofHours(1)));
        assertThat(
            owner.send(post(batch + "/restore"), Map.of("ids", List.of(remaining.get("firstId").asString())))
                .getResponse()
                .getStatus())
            .isEqualTo(410);
        final var expiredReplay = body(
            owner.send(post(path).header("Idempotency-Key", key), Map.of("decks", selection, "action", "DELETE")));
        assertThat(expiredReplay.at("/deletion/firstTitle").isNull()).isTrue();
        cleanup.purgeExpired();
        assertThat(rowsFor("review_logs", restoredCard)).isEqualTo(1);
        assertThat(rowsFor("review_logs", remainingCard)).isZero();
        assertThat(body(owner.send(get(path))).get("decks").isEmpty()).isTrue();
    }

    @Test
    void selectedCardRestorePreservesItsProgressAndWholeUndoRestoresTheRemainder() throws Exception {
        final var owner = new Browser();
        final var deck = owner.createDeck("Biology");
        final var first = owner.addRatedCard(deck, "Cell structure");
        final var second = owner.addRatedCard(deck, "Active transport");
        final var cards = body(owner.send(get(deck + "/cards"))).get("items");
        final var history = jdbc.queryForList("select * from review_logs where card_id = ?", first);
        final var schedule = jdbc.queryForList("select * from schedules where card_id = ?", first);
        final var key = UUID.randomUUID();
        final var path = deck + "/cards/deletions";
        final var batch = path + "/" + key;
        final var delete = body(owner.send(post(path).header("Idempotency-Key", key), Map.of("cards", cards)));
        final var deadline = delete.at("/deletion/undoUntil");
        final var intended = Map.of("ids", List.of(Long.toString(first)));
        final var recovery = "/api/v1/decks/deletions";

        now.updateAndGet(time -> time.plus(Duration.ofHours(23)));
        final var items = owner.send(get(batch + "/items"));
        assertThat(items.getResponse().getStatus()).isEqualTo(200);
        assertThat(body(items).get("items").size()).isEqualTo(2);
        assertThat(
            owner.send(post(batch + "/restore"), Map.of("ids", List.of("9223372036854775807")))
                .getResponse()
                .getStatus())
            .isEqualTo(422);
        final var result = owner.send(post(batch + "/restore"), intended);
        assertThat(result.getResponse().getStatus()).isEqualTo(200);
        assertThat(body(result).get("cardCount").asInt()).isEqualTo(1);
        assertThat(body(owner.send(post(batch + "/restore"), intended))).isEqualTo(body(result));
        final var remaining = body(owner.send(get(recovery))).at("/cards/0");
        assertThat(remaining.get("cardCount").asInt()).isEqualTo(1);
        assertThat(remaining.get("firstQuestion").asString()).isEqualTo("Active transport");
        assertThat(remaining.get("undoUntil")).isEqualTo(deadline);
        assertThat(remaining.get("firstId").asString()).isEqualTo(Long.toString(second));
        final var replayedDelete = body(owner.send(post(path).header("Idempotency-Key", key), Map.of("cards", cards)));
        final var checkedDelete = body(owner.send(get(batch)));
        assertThat(replayedDelete.at("/deletion/restoredCardIds/0").asString()).isEqualTo(Long.toString(first));
        assertThat(checkedDelete.at("/deletion")).isEqualTo(replayedDelete.at("/deletion"));
        assertThat(body(owner.send(get(deck + "/cards"))).at("/items/0/id").asLong()).isEqualTo(first);
        assertThat(jdbc.queryForList("select * from review_logs where card_id = ?", first)).isEqualTo(history);
        assertThat(jdbc.queryForList("select * from schedules where card_id = ?", first)).isEqualTo(schedule);

        assertThat(body(owner.send(post(batch + "/undo"))).get("cardCount").asInt()).isEqualTo(2);
        assertThat(body(owner.send(get(recovery))).get("cards").isEmpty()).isTrue();
        assertThat(rowsFor("review_logs", second)).isEqualTo(1);
    }

    @Test
    void pagedCardRecoveryStopsAtTheOriginalDeadlineAfterPartialRestore() throws Exception {
        final var owner = new Browser();
        final var deck = owner.createDeck("Geography");
        final var restoredCard = owner.addRatedCard(deck, "Capital city");
        for (int index = 1; index < 20; index++) {
            assertThat(
                owner.send(post(deck + "/cards"), card("Geography question " + index, "Answer"))
                    .getResponse()
                    .getStatus())
                .isEqualTo(201);
        }
        final var restoredLastCard = owner.addRatedCard(deck, "Largest island");
        final var path = deck + "/cards/deletions";
        final var key = UUID.randomUUID();
        final var batch = path + "/" + key;
        final var firstPageOfCards = body(owner.send(get(deck + "/cards?limit=50"))).get("items");
        final var deletion = body(
            owner.send(post(path).header("Idempotency-Key", key), Map.of("cards", firstPageOfCards)));
        final var deadline = Instant.parse(deletion.at("/deletion/undoUntil").asString());
        assertThat(deadline).isEqualTo(now.get().plus(RECOVERY_WINDOW));

        final var firstPage = body(owner.send(get(batch + "/items")));
        final var lastPage = body(owner.send(get(batch + "/items?page=1")));
        assertThat(firstPage.get("items").size()).isEqualTo(20);
        assertThat(firstPage.get("hasNext").asBoolean()).isTrue();
        assertThat(lastPage.get("items").size()).isEqualTo(1);
        assertThat(lastPage.get("hasNext").asBoolean()).isFalse();
        assertThat(owner.send(get(batch + "/items?page=250")).getResponse().getStatus()).isEqualTo(422);
        final var lastCard = lastPage.at("/items/0/id").asString();
        assertThat(lastCard).isEqualTo(Long.toString(restoredLastCard));

        now.set(deadline.minusSeconds(1));
        final var chosen = Map.of("ids", List.of(Long.toString(restoredCard), lastCard));
        assertThat(body(owner.send(post(batch + "/restore"), chosen)).get("cardCount").asInt()).isEqualTo(2);
        final var remaining = body(owner.send(get("/api/v1/decks/deletions"))).at("/cards/0");
        assertThat(remaining.get("cardCount").asInt()).isEqualTo(19);
        assertThat(remaining.get("undoUntil")).isEqualTo(deletion.at("/deletion/undoUntil"));

        now.set(deadline);
        assertThat(
            owner.send(post(batch + "/restore"), Map.of("ids", List.of(remaining.get("firstId").asString())))
                .getResponse()
                .getStatus())
            .isEqualTo(410);
        cleanup.purgeExpired();
        assertThat(body(owner.send(get(deck + "/cards"))).get("items").size()).isEqualTo(2);
        assertThat(rowsFor("review_logs", restoredCard)).isEqualTo(1);
        assertThat(rowsFor("review_logs", Long.parseLong(lastCard))).isEqualTo(1);
        assertThat(body(owner.send(get(batch + "/items"))).get("items").isEmpty()).isTrue();
    }

    @Test
    void recentlyDeletedListsOnlyOwnedDecksAndRestoresUntilTwentyFourHours() throws Exception {
        var owner = new Browser();
        final var other = new Browser();
        var deck = owner.createDeck("Biology");
        final var card = owner.addRatedCard(deck, "Cell structure");
        final var before = body(owner.send(get(deck + "/cards")));
        var selection = body(owner.send(get("/api/v1/decks"))).get("items");
        var requestId = UUID.randomUUID();
        var path = "/api/v1/decks/deletions";
        final var undo = path + "/" + requestId + "/undo";
        final var saved = body(
            owner
                .send(post(path).header("Idempotency-Key", requestId), Map.of("decks", selection, "action", "DELETE")));

        now.updateAndGet(time -> time.plus(Duration.ofHours(23)));
        var recovery = owner.send(get(path));
        assertThat(recovery.getResponse().getStatus()).isEqualTo(200);
        var groups = body(recovery).get("decks");
        assertThat(groups.size()).isEqualTo(1);
        assertThat(groups.at("/0/requestId").asString()).isEqualTo(requestId.toString());
        assertThat(groups.at("/0/firstTitle").asString()).isEqualTo("Biology");
        assertThat(groups.at("/0/cardCount").asInt()).isEqualTo(1);
        assertThat(groups.at("/0/undoUntil")).isEqualTo(saved.at("/deletion/undoUntil"));
        assertThat(body(other.send(get(path))).get("decks").isEmpty()).isTrue();
        assertThat(other.send(post(undo)).getResponse().getStatus()).isEqualTo(404);
        assertThat(body(owner.send(get("/api/v1/decks"))).get("undoableDeletions").isEmpty()).isTrue();

        assertThat(body(owner.send(post(undo))).get("items")).isEqualTo(selection);
        assertThat(body(owner.send(get(deck + "/cards"))).get("items")).isEqualTo(before.get("items"));
        assertThat(rowsFor("review_logs", card)).isEqualTo(1);
        assertThat(rowsFor("schedules", card)).isEqualTo(1);
        assertThat(body(owner.send(get(path))).get("decks").isEmpty()).isTrue();
    }

    @Test
    void recentlyDeletedCardsRestoreOriginalContentAndStudyRecords(CapturedOutput output) throws Exception {
        var owner = new Browser();
        final var other = new Browser();
        final var deck = owner.createDeck("Biology");
        final var card = owner.addRatedCard(deck, "Cell structure");
        owner.addRatedCard(deck, "Active transport");
        final var before = body(owner.send(get(deck + "/cards"))).get("items");
        final var history = jdbc.queryForList("select * from review_logs where card_id = ?", card);
        final var schedules = jdbc.queryForList("select * from schedules where card_id = ?", card);
        final var requestId = UUID.randomUUID();
        final var path = deck + "/cards/deletions";
        final var undo = path + "/" + requestId + "/undo";
        final var recovery = "/api/v1/decks/deletions";
        var draft = Map.of("cards", before);
        var response = owner.send(post(path).header("Idempotency-Key", requestId), draft);
        assertThat(response.getResponse().getStatus()).isEqualTo(200);
        assertThat(body(owner.send(post(path).header("Idempotency-Key", requestId), draft))).isEqualTo(body(response));
        assertThat(body(owner.send(get(deck + "/cards"))).get("items").isEmpty()).isTrue();
        assertThat(body(owner.send(get("/api/v1/cards/due"))).get("totalCards").asInt()).isZero();
        var scheduled = assertOneCardDeletionEvent(output, "card.deletion_scheduled", "present", "pending_deletion", 2);
        assertThat(scheduled.at("/entity/id").asString()).isEqualTo(requestId.toString());

        now.updateAndGet(time -> time.plus(Duration.ofHours(23)));
        var summary = get("/api/v1/cards/due").param("summaryOnly", "true");
        assertThat(body(owner.send(summary)).get("recoveryRefreshAfterMs").asLong())
            .isEqualTo(Duration.ofHours(1).toMillis());
        var entries = body(owner.send(get(recovery))).get("cards");
        assertThat(entries.size()).isEqualTo(1);
        assertThat(entries.at("/0/requestId").asString()).isEqualTo(requestId.toString());
        assertThat(entries.at("/0/cardCount").asInt()).isEqualTo(2);
        assertThat(body(other.send(get(recovery))).get("cards").isEmpty()).isTrue();
        assertThat(other.send(post(undo)).getResponse().getStatus()).isEqualTo(404);
        var restored = owner.send(post(undo));
        assertThat(restored.getResponse().getStatus()).isEqualTo(200);
        assertThat(body(restored).get("cardCount").asInt()).isEqualTo(2);
        assertThat(body(owner.send(post(undo)))).isEqualTo(body(restored));
        var undone = assertOneCardDeletionEvent(output, "card.deletion_undone", "pending_deletion", "present", 2);
        assertThat(undone.at("/entity/id").asString()).isEqualTo(requestId.toString());
        assertThat(body(owner.send(get(deck + "/cards"))).get("items")).isEqualTo(before);
        assertThat(body(owner.send(get(recovery))).get("cards").isEmpty()).isTrue();
        assertThat(jdbc.queryForList("select * from review_logs where card_id = ?", card)).isEqualTo(history);
        assertThat(jdbc.queryForList("select * from schedules where card_id = ?", card)).isEqualTo(schedules);
    }

    @Test
    void replayedCardRestoreReportsOnlyTheCardsStillVisibleInTheRenamedDeck() throws Exception {
        var owner = new Browser();
        var deck = owner.createDeck("Biology");
        var card = body(owner.send(post(deck + "/cards"), card("Cell structure", "Answer"))).get("id").asLong();
        owner.send(post(deck + "/cards"), card("Active transport", "Answer"));
        var cards = body(owner.send(get(deck + "/cards"))).get("items");
        var path = deck + "/cards/deletions";
        var requestId = UUID.randomUUID();
        var undo = path + "/" + requestId + "/undo";
        assertThat(
            owner.send(post(path).header("Idempotency-Key", requestId), Map.of("cards", cards))
                .getResponse()
                .getStatus())
            .isEqualTo(200);
        assertThat(body(owner.send(post(undo))).get("cardCount").asInt()).isEqualTo(2);
        assertThat(owner.send(patch(deck), Map.of("title", "Ecology")).getResponse().getStatus()).isEqualTo(200);
        assertThat(owner.send(delete("/api/v1/cards/" + card)).getResponse().getStatus()).isEqualTo(204);
        var replay = body(owner.send(post(undo)));
        assertThat(replay.get("cardCount").asInt()).isEqualTo(1);
        assertThat(replay.get("deckTitle").asString()).isEqualTo("Ecology");
        assertThat(body(owner.send(get(path + "/" + requestId))).get("restoration")).isEqualTo(replay);
        assertThat(body(owner.send(get(deck + "/cards"))).get("items").size()).isEqualTo(1);
    }

    @Test
    void deletingUnstudiedContentDoesNotScheduleTodayRefresh() throws Exception {
        var owner = new Browser();
        owner.createDeck("Empty deck");
        var selectedDecks = body(owner.send(get("/api/v1/decks"))).get("items");
        var removedDeck = owner.send(
            post("/api/v1/decks/deletions").header("Idempotency-Key", UUID.randomUUID()),
            Map.of("decks", selectedDecks, "action", "DELETE"));
        assertThat(removedDeck.getResponse().getStatus()).isEqualTo(200);

        var deck = owner.createDeck("Unstudied");
        owner.send(post(deck + "/cards"), card("A new card", "Answer"));
        var cards = body(owner.send(get(deck + "/cards"))).get("items");
        var removedCard = owner
            .send(post(deck + "/cards/deletions").header("Idempotency-Key", UUID.randomUUID()), Map.of("cards", cards));
        assertThat(removedCard.getResponse().getStatus()).isEqualTo(200);

        var summary = get("/api/v1/cards/due").param("summaryOnly", "true");
        assertThat(body(owner.send(summary)).path("recoveryRefreshAfterMs").isNumber()).isFalse();
    }

    @Test
    void undoExpiresAtTheDeadlineAndPurgeTimingDoesNotAffectToday() throws Exception {
        var owner = new Browser();
        var deck = owner.createDeck("Biology");
        final long card = owner.addRatedCard(deck, "Cell structure");
        var selection = body(owner.send(get("/api/v1/decks"))).get("items");
        var key = UUID.randomUUID();
        final String undo = "/api/v1/decks/deletions/" + key + "/undo";
        assertThat(
            owner
                .send(
                    post("/api/v1/decks/deletions").header("Idempotency-Key", key),
                    Map.of("decks", selection, "action", "DELETE"))
                .getResponse()
                .getStatus())
            .isEqualTo(200);
        assertThat(store.storageUse(owner.id, now.get()).counted().decks()).isEqualTo(1);
        assertThat(body(owner.send(get("/api/v1/cards/due"))).get("studyDays").toString()).contains("\"studied\":true");

        now.updateAndGet(time -> time.plus(RECOVERY_WINDOW));
        assertThat(owner.send(post(undo)).getResponse().getStatus()).isEqualTo(410);
        assertThat(store.storageUse(owner.id, now.get()).counted().decks()).isZero();
        assertThat(body(owner.send(get("/api/v1/decks"))).get("undoableDeletions").isEmpty()).isTrue();
        var beforePurge = body(owner.send(get("/api/v1/cards/due")));
        assertThat(beforePurge.get("studyDays").toString()).doesNotContain("\"studied\":true");
        assertThat(rowsFor("review_logs", card)).isEqualTo(1);

        cleanup.purgeExpired();
        assertThat(rowsFor("review_logs", card)).isZero();
        assertThat(rowsFor("schedules", card)).isZero();
        assertThat(body(owner.send(get("/api/v1/cards/due")))).isEqualTo(beforePurge);

        now.updateAndGet(time -> time.minusSeconds(1));
        assertThat(owner.send(post(undo)).getResponse().getStatus()).isEqualTo(410);
    }

    @Test
    void cleanupContinuesPastTheFirstPageWhenAnOwnerIsLocked() throws Exception {
        var locked = new Browser();
        var available = new Browser();
        locked.createDeck("Busy deck");
        jdbc.update("""
            insert into decks(owner_id, title, created_at, updated_at)
            select ?, 'Expired deck ' || number, now(), now() from generate_series(1, 101) number
            """, available.id);
        jdbc.update("""
            insert into deck_deletions(owner_id, request_id, deck_ids, request_hash, undo_until)
            select owner_id, gen_random_uuid(), array[id], decode('00', 'hex'), ?
            from decks where owner_id in (?, ?)
            """, now.get().atOffset(ZoneOffset.UTC), locked.id, available.id);
        jdbc.update("""
            update decks d set deletion_id = r.request_id
            from deck_deletions r where r.owner_id = d.owner_id and r.deck_ids[1] = d.id and d.owner_id in (?, ?)
            """, locked.id, available.id);

        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            new TransactionTemplate(transactions).executeWithoutResult(_ -> {
                jdbc.queryForObject("select id from users where id = ? for no key update", UUID.class, locked.id);
                var purge = workers.submit(cleanup::purgeExpired);
                assertThat(purge).succeedsWithin(10, TimeUnit.SECONDS);
                assertThat(
                    jdbc.queryForObject("select count(*) from decks where owner_id = ?", Long.class, available.id))
                    .isZero();
                assertThat(jdbc.queryForObject("select count(*) from decks where owner_id = ?", Long.class, locked.id))
                    .isEqualTo(1);
            });
        }
        cleanup.purgeExpired();
        assertThat(jdbc.queryForObject("select count(*) from decks where owner_id = ?", Long.class, locked.id))
            .isZero();
    }

    @Test
    void deckAndCardCapacityStayReservedOnlyDuringTheUndoWindow() throws Exception {
        var owner = new Browser();
        final String recipient = owner.createDeck("Keep this deck");
        String removed = owner.createDeck("Remove this deck");
        jdbc.update("""
            insert into decks(owner_id, title, created_at, updated_at)
            select ?, 'Deck ' || number, now(), now() from generate_series(1, ?) number
            """, owner.id, DeckService.MAX_DECKS_PER_LEARNER - 2);
        jdbc.update("""
            insert into cards(deck_id, position, question, answer, created_at, updated_at)
            select d.id, number, 'Question', 'Answer', now(), now()
            from decks d cross join generate_series(1, ?) number
            where d.owner_id = ? and d.title = 'Remove this deck'
            """, DeckService.MAX_CARDS_PER_LEARNER, owner.id);
        assertThat(owner.send(delete(removed)).getResponse().getStatus()).isEqualTo(204);

        final var newDeck = Map.of("title", "Another deck");
        final var importedCards = Map.of("cards", List.of(card("Imported question", "Answer")));
        var refusedDeck = owner.send(post("/api/v1/decks"), newDeck);
        assertThat(refusedDeck.getResponse().getStatus()).isEqualTo(409);
        assertThat(body(refusedDeck).get("reason").asString()).isEqualTo("DECK_LIMIT");
        assertThat(body(refusedDeck).path("retryAfterSeconds").asLong()).isEqualTo(RECOVERY_WINDOW.toSeconds());
        final var importKey = UUID.randomUUID();
        var refusedImport = owner.send(post(recipient + "/import").header("Idempotency-Key", importKey), importedCards);
        assertThat(refusedImport.getResponse().getStatus()).isEqualTo(409);
        assertThat(body(refusedImport).get("reason").asString()).isEqualTo("CARD_LIMIT");
        assertThat(body(refusedImport).path("retryAfterSeconds").asLong()).isEqualTo(RECOVERY_WINDOW.toSeconds());

        now.updateAndGet(time -> time.plus(RECOVERY_WINDOW));
        assertThat(owner.send(post("/api/v1/decks"), newDeck).getResponse().getStatus()).isEqualTo(201);
        assertThat(
            owner.send(post(recipient + "/import").header("Idempotency-Key", importKey), importedCards)
                .getResponse()
                .getStatus())
            .isEqualTo(201);
        assertThat(countedCards(owner)).isEqualTo(1);
    }

    @Test
    void cardCapacityReportsTheFirstExpiryEvenWhenTheDeckIsDeletedLater() throws Exception {
        var owner = new Browser();
        var recipient = owner.createDeck("Keep this deck");
        var source = owner.createDeck("Remove this deck");
        jdbc.update("""
            insert into cards(deck_id, position, question, answer, created_at, updated_at)
            select ?, number, 'Question', 'Answer', now(), now() from generate_series(1, ?) number
            """, deckId(source), DeckService.MAX_CARDS_PER_LEARNER);
        long card = jdbc.queryForObject("select min(id) from cards where deck_id = ?", Long.class, deckId(source));
        assertThat(owner.send(delete("/api/v1/cards/" + card)).getResponse().getStatus()).isEqualTo(204);

        var draft = Map.of("cards", List.of(card("Imported question", "Answer")));
        var importKey = UUID.randomUUID();
        var blocked = owner.send(post(recipient + "/import").header("Idempotency-Key", importKey), draft);
        assertThat(blocked.getResponse().getStatus()).isEqualTo(409);
        assertThat(body(blocked).path("retryAfterSeconds").asLong()).isEqualTo(RECOVERY_WINDOW.toSeconds());

        Duration gap = Duration.ofHours(1);
        now.updateAndGet(time -> time.plus(gap));
        assertThat(owner.send(delete(source)).getResponse().getStatus()).isEqualTo(204);
        var stillBlocked = owner.send(post(recipient + "/import").header("Idempotency-Key", importKey), draft);
        assertThat(stillBlocked.getResponse().getStatus()).isEqualTo(409);
        assertThat(body(stillBlocked).path("retryAfterSeconds").asLong())
            .isEqualTo(RECOVERY_WINDOW.minus(gap).toSeconds());

        now.updateAndGet(time -> time.plus(RECOVERY_WINDOW.minus(gap)));
        var imported = owner.send(post(recipient + "/import").header("Idempotency-Key", importKey), draft);
        assertThat(imported.getResponse().getStatus()).isEqualTo(201);
        assertThat(countedCards(owner)).isEqualTo(DeckService.MAX_CARDS_PER_LEARNER);
    }

    @Test
    void cardOriginRecordsHowEachCardWasAddedAndSurvivesEditsAndRestores() throws Exception {
        var owner = new Browser();
        String deck = owner.createDeck("Cell Biology");
        var added = owner.send(post(deck + "/cards"), card("Typed question", "Answer"));
        assertThat(added.getResponse().getStatus()).isEqualTo(201);
        long typed = body(added).get("id").asLong();
        var pasted = Map.of("cards", List.of(card("Pasted 1", "Answer"), card("Pasted 2", "Answer")));
        assertThat(
            owner.send(post(deck + "/import").header("Idempotency-Key", UUID.randomUUID()), pasted)
                .getResponse()
                .getStatus())
            .isEqualTo(201);
        assertThat(cardOrigins(deck)).containsExactly("TYPED", "IMPORTED", "IMPORTED");

        long imported = jdbc.queryForObject("select max(id) from cards where deck_id = ?", Long.class, deckId(deck));
        for (long id : List.of(typed, imported)) {
            var edited = owner
                .send(patch("/api/v1/cards/" + id).header("X-Content-Version", 1), card("Edited " + id, "New answer"));
            assertThat(edited.getResponse().getStatus()).isEqualTo(200);
        }
        UUID deletion = UUID.randomUUID();
        var selection = List.of(typed, imported)
            .stream()
            .map(id -> Map.of("id", Long.toString(id), "contentVersion", 2))
            .toList();
        assertThat(
            owner.send(post(deck + "/cards/deletions").header("Idempotency-Key", deletion), Map.of("cards", selection))
                .getResponse()
                .getStatus())
            .isEqualTo(200);
        assertThat(owner.send(post(deck + "/cards/deletions/" + deletion + "/undo")).getResponse().getStatus())
            .isEqualTo(200);
        assertThat(cardOrigins(deck)).containsExactly("TYPED", "IMPORTED", "IMPORTED");

        jdbc.update("""
            insert into cards(deck_id, position, question, answer, created_at, updated_at)
            values (?, 9, 'Added by the previous server', 'Answer', now(), now())
            """, deckId(deck));
        assertThat(cardOrigins(deck)).last().isNull();
        assertThatThrownBy(() -> jdbc.update("update cards set origin = 'GUESSED' where id = ?", typed))
            .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void marksCardsFromTheAiChatHelperAndKeepsTheMarkWhenRetried() throws Exception {
        var owner = new Browser();
        String deck = owner.createDeck("Cell Biology");
        UUID key = UUID.randomUUID();
        var cards = List.of(card("From a chat", "Answer"));
        var fromHelper = Map.of("cards", cards, "fromAiChat", true);

        var imported = owner.send(post(deck + "/import").header("Idempotency-Key", key), fromHelper);
        assertThat(imported.getResponse().getStatus()).isEqualTo(201);
        var retried = owner.send(post(deck + "/import").header("Idempotency-Key", key), Map.of("cards", cards));
        assertThat(retried.getResponse().getStatus()).isEqualTo(201);
        assertThat(body(retried)).isEqualTo(body(imported));

        var pasted = Map.of("cards", List.of(card("From a document", "Answer")), "fromAiChat", false);
        var second = owner.send(post(deck + "/import").header("Idempotency-Key", UUID.randomUUID()), pasted);
        assertThat(second.getResponse().getStatus()).isEqualTo(201);
        assertThat(cardOrigins(deck)).containsExactly("HELPER", "IMPORTED");
    }

    private List<String> cardOrigins(String deck) {
        return jdbc.queryForList("select origin from cards where deck_id = ? order by id", String.class, deckId(deck));
    }

    @Test
    void rejectsInvalidConfirmationTitlesAndMatchesLegacyTitlesExactly() throws Exception {
        var owner = new Browser();
        var path = owner.createDeck("Legacy title");
        long id = Long.parseLong(path.substring(path.lastIndexOf('/') + 1));
        String legacyTitle = " " + "Long title ".repeat(6);
        jdbc.update("update decks set title = ? where id = ?", legacyTitle, id);
        for (String invalidTitle : List.of(" ", "Legacy\0title")) {
            var rename = owner.send(patch(path + "/rename"), Map.of("title", "Short", "expectedTitle", invalidTitle));
            assertThat(rename.getResponse().getStatus()).isEqualTo(422);
            var selection = List.of(Map.of("id", Long.toString(id), "title", invalidTitle, "archived", false));
            var deletion = owner.send(post("/api/v1/decks/bulk"), Map.of("decks", selection, "action", "DELETE"));
            assertThat(deletion.getResponse().getStatus()).isEqualTo(422);
        }
        String unpairedSurrogate = "Legacy\\uD800title";
        var invalidRename = owner.send(
            patch(path + "/rename").contentType("application/json")
                .content("{\"title\":\"Short\",\"expectedTitle\":\"" + unpairedSurrogate + "\"}"));
        assertThat(invalidRename.getResponse().getStatus()).isEqualTo(422);
        var invalidDelete = owner.send(
            post("/api/v1/decks/bulk").contentType("application/json")
                .content(
                    "{\"action\":\"DELETE\",\"decks\":[{\"id\":\"" + id + "\",\"title\":\"" + unpairedSurrogate
                        + "\",\"archived\":false}]}"));
        assertThat(invalidDelete.getResponse().getStatus()).isEqualTo(422);

        var rename = owner.send(patch(path + "/rename"), Map.of("title", "Short", "expectedTitle", legacyTitle));
        assertThat(rename.getResponse().getStatus()).isEqualTo(200);
        assertThat(body(rename).path("title").asText()).isEqualTo("Short");
    }

    @Test
    void changedDeckRejectsTheWholeConfirmedAction() throws Exception {
        var owner = new Browser();
        var first = owner.createDeck("First deck");
        var second = owner.createDeck("Second deck");
        long reviewedCard = owner.addRatedCard(first, "A card to preserve");
        var original = body(owner.send(get("/api/v1/decks"))).get("items");

        assertThat(owner.send(patch(second), Map.of("title", "New title")).getResponse().getStatus()).isEqualTo(200);
        var rename = owner
            .send(patch(second + "/rename"), Map.of("title", "Old draft", "expectedTitle", "Second deck"));
        assertThat(rename.getResponse().getStatus()).isEqualTo(409);
        assertThat(body(rename).get("reason").asText()).isEqualTo("STALE_DECK");
        var delete = owner.send(post("/api/v1/decks/bulk"), Map.of("decks", original, "action", "DELETE"));
        assertThat(delete.getResponse().getStatus()).isEqualTo(409);
        assertThat(body(delete).get("reason").asText()).isEqualTo("STALE_DECK");
        assertThat(body(owner.send(get(second + "/cards"))).at("/deck/title").asText()).isEqualTo("New title");
        assertThat(
            jdbc.queryForObject("select count(*) from review_logs where card_id = ?", Integer.class, reviewedCard))
            .isEqualTo(1);

        var beforePause = body(owner.send(get("/api/v1/decks"))).get("items");
        assertThat(owner.send(put(second + "/archive")).getResponse().getStatus()).isEqualTo(204);
        var pause = owner.send(post("/api/v1/decks/bulk"), Map.of("decks", beforePause, "action", "PAUSE"));
        assertThat(pause.getResponse().getStatus()).isEqualTo(409);
        assertThat(body(owner.send(get(first + "/cards"))).at("/deck/archived").asBoolean()).isFalse();
    }

    @Test
    void writesNamingAnotherLearnerAreRefusedBeforeTheyReachThisAccount(CapturedOutput output) throws Exception {
        var learner = new Browser();
        var refused = learner.send(
            post("/api/v1/decks").header("X-Revue-Learner", "first_learner"),
            Map.of("title", "First learner's deck"));
        assertThat(refused.getResponse().getStatus()).isEqualTo(403);
        assertThat(jdbc.queryForObject("select count(*) from decks where owner_id = ?", Integer.class, learner.id))
            .isZero();
        assertThat(StructuredEvents.named(output, "auth.access_denied")).singleElement()
            .satisfies(event -> assertThat(event.at("/event/reason").asString()).isEqualTo("learner_mismatch"));
        assertThat(output.getOut()).doesNotContain("first_learner", learner.username);

        var own = learner
            .send(post("/api/v1/decks").header("X-Revue-Learner", learner.username), Map.of("title", "Own deck"));
        assertThat(own.getResponse().getStatus()).isEqualTo(201);
    }

    @Test
    void privateAnswersNameTheSignedInLearnerSoAnEarlyReadCanBeMatched() throws Exception {
        var learner = new Browser();

        var answer = learner.send(get("/api/v1/decks")).getResponse();

        assertThat(answer.getStatus()).isEqualTo(200);
        assertThat(answer.getHeader("X-Revue-Learner")).isEqualTo(learner.username);
    }

    @Test
    void decksAreCreatedRenamedAndListedOnlyForTheirOwner(CapturedOutput output) throws Exception {
        var owner = new Browser();
        var other = new Browser();
        var created = owner.send(post("/api/v1/decks"), Map.of("title", "  " + PRIVATE_TEXT + "  "));
        assertThat(created.getResponse().getStatus()).isEqualTo(201);
        assertThat(created.getResponse().getHeader("Cache-Control")).contains("no-store", "private");
        JsonNode deck = body(created);
        assertThat(deck.get("title").asString()).isEqualTo(PRIVATE_TEXT);
        assertThat(deck.get("cardCount").asLong()).isZero();
        String deckPath = "/api/v1/decks/" + deck.get("id").asString();

        assertThat(body(other.send(get("/api/v1/decks"))).get("items").isEmpty()).isTrue();
        assertThat(other.send(patch(deckPath), Map.of("title", "Taken")).getResponse().getStatus()).isEqualTo(404);
        assertThat(other.send(get(deckPath + "/cards")).getResponse().getStatus()).isEqualTo(404);
        assertThat(other.send(post(deckPath + "/cards"), card("Question", "Answer")).getResponse().getStatus())
            .isEqualTo(404);
        assertThat(other.send(delete(deckPath)).getResponse().getStatus()).isEqualTo(404);

        assertThat(owner.send(patch(deckPath), Map.of("title", " ")).getResponse().getStatus()).isEqualTo(422);
        assertThat(
            owner.send(patch(deckPath), Map.of("title", "x".repeat(DeckTitle.MAX_LENGTH + 1)))
                .getResponse()
                .getStatus())
            .isEqualTo(422);
        var renamed = body(owner.send(patch(deckPath), Map.of("title", "Biology quiz")));
        assertThat(renamed.get("title").asString()).isEqualTo("Biology quiz");
        var listed = body(owner.send(get("/api/v1/decks"))).get("items");
        assertThat(listed.size()).isEqualTo(1);
        assertThat(listed.get(0).get("title").asString()).isEqualTo("Biology quiz");

        var events = StructuredEvents.named(output, "deck.created");
        assertThat(events).hasSize(1);
        assertThat(events.getFirst().at("/actor/id").asString()).isEqualTo(owner.id.toString());
        assertThat(events.getFirst().at("/entity/id").asString()).isEqualTo(deck.get("id").asString());
        assertThat(events.getFirst().at("/operation/id").asString()).isNotBlank();
        assertThat(output.getAll()).doesNotContain(PRIVATE_TEXT);
    }

    @Test
    void deckNamesAllowFiftyCharactersAndRejectLongerWrites() throws Exception {
        var owner = new Browser();
        String title = "x".repeat(50);
        assertThat(owner.send(post("/api/v1/decks"), Map.of("title", title + "x")).getResponse().getStatus())
            .isEqualTo(422);
        String deckPath = owner.createDeck(title);
        assertThat(owner.send(patch(deckPath), Map.of("title", title + "x")).getResponse().getStatus()).isEqualTo(422);
        assertThat(body(owner.send(get("/api/v1/decks"))).get("items").get(0).get("title").asString()).isEqualTo(title);
    }

    @Test
    void anotherLearnerCannotReadEditOrRateAnOwnersScheduledCard() throws Exception {
        var owner = new Browser();
        String deck = owner.createDeck("Owner only");
        final long cardId = owner.addRatedCard(deck, PRIVATE_TEXT);
        now.set(Instant.parse("2027-01-01T00:00:00Z"));
        var ownerRead = owner.send(get(deck + "/cards"));
        assertThat(ownerRead.getResponse().getStatus()).isEqualTo(200);
        final var original = body(ownerRead);
        assertThat(original.at("/items/0/question").asString()).isEqualTo(PRIVATE_TEXT);
        final var schedule = jdbc.queryForMap("select * from schedules where card_id = ?", cardId);
        final var history = jdbc.queryForList("select * from review_logs where card_id = ?", cardId);

        var other = new Browser();
        var read = other.send(get(deck + "/cards"));
        assertPrivateCardHidden(read);
        var edit = other
            .send(patch("/api/v1/cards/" + cardId).header("X-Content-Version", 1), card("Changed", "Changed"));
        assertPrivateCardHidden(edit);
        var rating = other.rate(cardId, 1);
        assertPrivateCardHidden(rating);

        assertThat(body(owner.send(get(deck + "/cards")))).isEqualTo(original);
        assertThat(jdbc.queryForMap("select * from schedules where card_id = ?", cardId)).isEqualTo(schedule);
        assertThat(jdbc.queryForList("select * from review_logs where card_id = ?", cardId)).isEqualTo(history);
    }

    @Test
    void listsOnlyOwnedDecksWithExactCountsIncludingEmptyDecks() throws Exception {
        var owner = new Browser();
        var other = new Browser();
        final String first = owner.createDeck("Empty");
        String populated = owner.createDeck("Populated");
        String privateDeck = other.createDeck("Other learner");
        owner.send(post(populated + "/cards"), card("Question 1", "Answer 1"));
        owner.send(post(populated + "/cards"), card("Question 2", "Answer 2"));
        other.send(post(privateDeck + "/cards"), card("Question", "Answer"));

        var items = body(owner.send(get("/api/v1/decks"))).get("items");
        assertThat(items.size()).isEqualTo(2);
        assertThat(first).endsWith("/" + items.get(0).get("id").asString());
        assertThat(items.get(0).get("cardCount").asLong()).isZero();
        assertThat(populated).endsWith("/" + items.get(1).get("id").asString());
        assertThat(items.get(1).get("cardCount").asLong()).isEqualTo(2);
    }

    @Test
    void cardTextIsCheckedAndTrimmedWithoutLoggingIt(CapturedOutput output) throws Exception {
        var owner = new Browser();
        String cardsPath = owner.createDeck("Chemistry") + "/cards";

        assertThat(owner.send(post(cardsPath), card(" ", "Answer")).getResponse().getStatus()).isEqualTo(422);
        assertThat(owner.send(post(cardsPath), Map.of("question", "Question")).getResponse().getStatus())
            .isEqualTo(422);
        assertThat(
            owner.send(post(cardsPath), card("Question", "x".repeat(CardText.MAX_ANSWER + 1)))
                .getResponse()
                .getStatus())
            .isEqualTo(422);
        var longest = owner
            .send(post(cardsPath), card("q".repeat(CardText.MAX_QUESTION), "a".repeat(CardText.MAX_ANSWER)));
        assertThat(longest.getResponse().getStatus()).isEqualTo(201);

        var draft = new HashMap<>(card("  " + PRIVATE_TEXT + "  ", " Line one\nLine two "));
        draft.put("explanation", "   ");
        draft.put("memoryHook", " Hook ");
        var added = body(owner.send(post(cardsPath), draft));
        assertThat(added.get("question").asString()).isEqualTo(PRIVATE_TEXT);
        assertThat(added.get("answer").asString()).isEqualTo("Line one\nLine two");
        assertThat(added.get("explanation").isNull()).isTrue();
        assertThat(added.get("memoryHook").asString()).isEqualTo("Hook");
        assertThat(added.get("source").isNull()).isTrue();
        assertThat(added.get("contentVersion").asInt()).isEqualTo(1);

        assertThat(StructuredEvents.named(output, "card.created")).hasSize(2);
        assertThat(output.getAll()).doesNotContain(PRIVATE_TEXT);
    }

    @Test
    void shortensNewAnswersWithoutBlockingEditsToOtherFieldsOnLegacyCards() throws Exception {
        var owner = new Browser();
        String cardsPath = owner.createDeck("Cell biology") + "/cards";
        var added = body(owner.send(post(cardsPath), card("Question", "Answer")));
        String cardId = added.get("id").asString();
        String path = "/api/v1/cards/" + cardId;
        String legacyAnswer = "a".repeat(300);
        jdbc.update("update cards set answer = ? where id = ?", legacyAnswer, Long.parseLong(cardId));

        assertThat(owner.send(post(cardsPath), card("Second question", "a".repeat(191))).getResponse().getStatus())
            .isEqualTo(422);
        var kept = owner.send(patch(path).header("X-Content-Version", 1), card("Edited question", legacyAnswer));
        assertThat(kept.getResponse().getStatus()).isEqualTo(200);
        assertThat(body(kept).get("answer").asString()).isEqualTo(legacyAnswer);
        var stillTooLong = owner
            .send(patch(path).header("X-Content-Version", 2), card("Edited question", "b".repeat(191)));
        assertThat(stillTooLong.getResponse().getStatus()).isEqualTo(422);
        var shortened = owner
            .send(patch(path).header("X-Content-Version", 2), card("Edited question", "b".repeat(190)));
        assertThat(shortened.getResponse().getStatus()).isEqualTo(200);
        assertThat(body(shortened).get("answer").asString()).hasSize(190);
    }

    @Test
    void nullCharactersAreRejectedInDeckNamesAndEveryCardFieldWithoutChangingData(CapturedOutput output)
        throws Exception {
        var owner = new Browser();
        String deckPath = owner.createDeck("Valid name");
        String cardsPath = deckPath + "/cards";
        var original = body(owner.send(post(cardsPath), card("Valid question", "Valid answer")));
        String cardPath = "/api/v1/cards/" + original.get("id").asString();
        String invalidText = PRIVATE_TEXT + '\0' + "tail";

        for (var request : List.of(post("/api/v1/decks"), patch(deckPath))) {
            var rejected = owner.send(request, Map.of("title", invalidText));
            assertThat(rejected.getResponse().getStatus()).isEqualTo(422);
            assertThat(body(rejected).get("reason").asString()).isEqualTo("INVALID_TEXT");
        }
        for (String field : List.of("question", "answer", "explanation", "memoryHook", "source")) {
            var draft = new HashMap<>(card("Valid question", "Valid answer"));
            draft.put(field, invalidText);
            for (var request : List.of(post(cardsPath), patch(cardPath))) {
                var rejected = owner.send(request, draft);
                assertThat(rejected.getResponse().getStatus()).isEqualTo(422);
                assertThat(body(rejected).get("reason").asString()).isEqualTo("INVALID_TEXT");
            }
        }

        var page = body(owner.send(get(cardsPath)));
        assertThat(page.get("deck").get("title").asString()).isEqualTo("Valid name");
        assertThat(page.get("items").size()).isEqualTo(1);
        assertThat(page.get("items").get(0)).isEqualTo(original);
        assertThat(body(owner.send(get("/api/v1/decks"))).get("items").size()).isEqualTo(1);
        assertThat(StructuredEvents.named(output, "card.edited")).isEmpty();
        assertThat(StructuredEvents.named(output, "card.created")).hasSize(1);
        assertThat(StructuredEvents.named(output, "deck.created")).hasSize(1);
        assertThat(output.getAll()).doesNotContain(PRIVATE_TEXT);
    }

    @Test
    void cardPagesKeepTheDeckSummaryForEmptyAndExhaustedCursors() throws Exception {
        var owner = new Browser();
        String cardsPath = owner.createDeck("Chemistry") + "/cards";
        var emptyPage = body(owner.send(get(cardsPath)));
        assertThat(emptyPage.get("deck").get("title").asString()).isEqualTo("Chemistry");
        assertThat(emptyPage.get("deck").get("cardCount").asLong()).isZero();
        assertThat(emptyPage.get("items").isEmpty()).isTrue();
        assertThat(emptyPage.get("nextCursor").isNull()).isTrue();

        var first = body(owner.send(post(cardsPath), card("First question", "First answer")));
        var second = body(owner.send(post(cardsPath), card("Second question", "Second answer")));
        var firstPage = body(owner.send(get(cardsPath + "?limit=1")));
        assertThat(firstPage.get("deck").get("cardCount").asLong()).isEqualTo(2);
        assertThat(firstPage.get("items").size()).isEqualTo(1);
        assertThat(firstPage.get("nextCursor").asString()).isEqualTo(first.get("id").asString());
        var secondPage = body(owner.send(get(cardsPath + "?limit=1&after=" + firstPage.get("nextCursor").asString())));
        assertThat(secondPage.get("deck").get("cardCount").asLong()).isEqualTo(2);
        assertThat(secondPage.get("items").get(0).get("id").asString()).isEqualTo(second.get("id").asString());
        assertThat(secondPage.get("nextCursor").isNull()).isTrue();
        var exhaustedPage = body(owner.send(get(cardsPath + "?after=" + second.get("id").asString())));
        assertThat(exhaustedPage.get("deck").get("cardCount").asLong()).isEqualTo(2);
        assertThat(exhaustedPage.get("items").isEmpty()).isTrue();
        assertThat(exhaustedPage.get("nextCursor").isNull()).isTrue();
        assertThat(owner.send(get(cardsPath + "?limit=101")).getResponse().getStatus()).isEqualTo(400);
        assertThat(owner.send(get(cardsPath + "?after=-1")).getResponse().getStatus()).isEqualTo(400);
    }

    @Test
    void cardSearchFiltersTheOwnedDeckBeforeApplyingItsCursorAndLimit(CapturedOutput output) throws Exception {
        var owner = new Browser();
        String cardsPath = owner.createDeck("Chemistry") + "/cards";
        owner.send(post(cardsPath), card("Earlier question", "Earlier answer"));
        final var questionMatch = body(owner.send(post(cardsPath), card(PRIVATE_TEXT + " 50%", "Question match")));
        final var answerMatch = body(owner.send(post(cardsPath), card("Later question", PRIVATE_TEXT + " half")));
        String otherDeck = owner.createDeck("Other deck") + "/cards";
        owner.send(post(otherDeck), card(PRIVATE_TEXT, "Another deck must not contribute"));

        var first = body(
            owner.send(get(cardsPath).param("q", "  PRIVATE-DECK-CONTENT-SENTINEL  ").param("limit", "1")));
        assertThat(first.get("deck").get("cardCount").asLong()).isEqualTo(3);
        assertThat(first.get("items").size()).isEqualTo(1);
        assertThat(first.get("items").get(0).get("id").asString()).isEqualTo(questionMatch.get("id").asString());
        assertThat(first.get("nextCursor").asString()).isEqualTo(questionMatch.get("id").asString());

        var second = body(
            owner.send(
                get(cardsPath).param("q", PRIVATE_TEXT)
                    .param("limit", "1")
                    .param("after", first.get("nextCursor").asString())));
        assertThat(second.get("items").size()).isEqualTo(1);
        assertThat(second.get("items").get(0).get("id").asString()).isEqualTo(answerMatch.get("id").asString());
        assertThat(second.get("nextCursor").isNull()).isTrue();

        var literal = body(owner.send(get(cardsPath).param("q", "%")));
        assertThat(literal.get("items").size()).isEqualTo(1);
        assertThat(literal.get("items").get(0).get("id").asString()).isEqualTo(questionMatch.get("id").asString());
        assertThat(body(owner.send(get(cardsPath).param("q", "absent"))).get("items").isEmpty()).isTrue();
        var other = new Browser();
        assertThat(other.send(get(cardsPath).param("q", PRIVATE_TEXT)).getResponse().getStatus()).isEqualTo(404);
        assertThat(owner.send(get(cardsPath).param("q", "x".repeat(201))).getResponse().getStatus()).isEqualTo(400);
        assertThat(output.getAll()).doesNotContain(PRIVATE_TEXT);
    }

    @Test
    void cardEditsVersionOnlyChangedTextAndStayPrivate(CapturedOutput output) throws Exception {
        var owner = new Browser();
        String cardsPath = owner.createDeck("Chemistry") + "/cards";
        var draft = new HashMap<>(card(PRIVATE_TEXT, "Original answer"));
        draft.put("memoryHook", "Hook");
        var added = body(owner.send(post(cardsPath), draft));
        String cardPath = "/api/v1/cards/" + added.get("id").asString();
        var edited = body(
            owner.send(patch(cardPath).header("X-Content-Version", 1), card(PRIVATE_TEXT, "A corrected answer")));
        assertThat(edited.get("answer").asString()).isEqualTo("A corrected answer");
        assertThat(edited.get("memoryHook").isNull()).isTrue();
        assertThat(edited.get("contentVersion").asInt()).isEqualTo(2);
        var stale = owner
            .send(patch(cardPath).header("X-Content-Version", 1), card("Changed question", "Original answer"));
        assertThat(stale.getResponse().getStatus()).isEqualTo(409);
        assertThat(body(stale).get("reason").asString()).isEqualTo("STALE_CARD");
        assertThat(owner.send(patch(cardPath), card("Unversioned", "Change")).getResponse().getStatus()).isEqualTo(409);
        var unchanged = body(
            owner
                .send(patch(cardPath).header("X-Content-Version", 2), card(" " + PRIVATE_TEXT, "A corrected answer ")));
        assertThat(unchanged.get("contentVersion").asInt()).isEqualTo(2);
        assertThat(owner.send(patch(cardPath), card("", "Answer")).getResponse().getStatus()).isEqualTo(422);

        var other = new Browser();
        assertThat(other.send(patch(cardPath), card("Stolen", "Answer")).getResponse().getStatus()).isEqualTo(404);
        assertThat(other.send(delete(cardPath)).getResponse().getStatus()).isEqualTo(404);
        String sharedCardPath = "/api/v1/cards/" + sharedCard();
        assertThat(owner.send(patch(sharedCardPath), card("Changed", "Answer")).getResponse().getStatus())
            .isEqualTo(404);
        assertThat(owner.send(delete(sharedCardPath)).getResponse().getStatus()).isEqualTo(404);

        var edits = StructuredEvents.named(output, "card.edited");
        assertThat(edits).hasSize(1);
        assertThat(edits.getFirst().at("/state/from").asString()).isEqualTo("1");
        assertThat(edits.getFirst().at("/state/to").asString()).isEqualTo("2");
        assertThat(StructuredEvents.named(output, "card.created")).hasSize(1);
        assertThat(output.getAll()).doesNotContain(PRIVATE_TEXT);
    }

    @Test
    void personalCardsEnterTodayUnderTheDailyAllowanceAndReturnOnTheirNextDate() throws Exception {
        var owner = new Browser();
        String cardsPath = owner.createDeck("Class handout") + "/cards";
        for (int number = 1; number <= 11; number++) {
            owner.send(post(cardsPath), card("Question " + number, "Answer " + number));
        }

        var queue = body(owner.send(get("/api/v1/cards/due")));
        assertThat(queue.get("totalCards").asInt()).isEqualTo(11);
        assertThat(queue.get("newCards").asInt()).isEqualTo(10);
        assertThat(queue.get("cards").size()).isEqualTo(5);
        JsonNode first = queue.get("cards").get(0);
        assertThat(first.get("question").asString()).isEqualTo("Question 1");
        assertThat(first.get("setTitle").asString()).isEqualTo("Class handout");
        assertThat(first.get("publisherName").isNull()).isTrue();
        assertThat(first.get("source").isNull()).isTrue();
        assertThat(first.get("keyIdeas").isEmpty()).isTrue();
        var other = new Browser();
        assertThat(body(other.send(get("/api/v1/cards/due"))).get("totalCards").asInt()).isZero();

        var cardIds = jdbc.queryForList("""
            select c.id from cards c join decks d on d.id = c.deck_id where d.owner_id = ? order by c.id
            """, Long.class, owner.id);
        assertThat(other.rate(cardIds.getFirst(), 0).getResponse().getStatus()).isEqualTo(404);
        var rated = owner.rate(cardIds.getFirst(), 0);
        assertThat(rated.getResponse().getStatus()).isEqualTo(200);
        LocalDate nextReview = LocalDate.parse(body(rated).get("nextReviewDate").asString());
        assertThat(nextReview).isAfter(LocalDate.of(2026, 11, 16));
        for (long cardId : cardIds.subList(1, 10)) {
            assertThat(owner.rate(cardId, 0).getResponse().getStatus()).isEqualTo(200);
        }
        var overAllowance = owner.rate(cardIds.getLast(), 0);
        assertThat(overAllowance.getResponse().getStatus()).isEqualTo(409);
        assertThat(body(overAllowance).get("reason").asString()).isEqualTo("DAILY_LIMIT");
        var afterStudy = body(owner.send(get("/api/v1/cards/due")));
        assertThat(afterStudy.get("newCards").asInt()).isZero();
        assertThat(afterStudy.get("dueCards").asInt()).isZero();
        assertThat(afterStudy.get("cards").isEmpty()).isTrue();

        now.set(nextReview.atStartOfDay(java.time.ZoneId.of("Asia/Manila")).toInstant());
        var onNextDate = body(owner.send(get("/api/v1/cards/due")));
        assertThat(onNextDate.get("dueCards").asInt()).isPositive();
        assertThat(onNextDate.get("newCards").asInt()).isEqualTo(1);
    }

    @Test
    void deckPagesReportTheDailyNewCardAllowanceSharedByAllDecks() throws Exception {
        var owner = new Browser();
        String studiedDeck = owner.createDeck("Studied deck") + "/cards";
        String otherDeck = owner.createDeck("Other deck") + "/cards";
        for (int number = 1; number <= 10; number++) {
            owner.send(post(studiedDeck), card("Question " + number, "Answer " + number));
        }
        owner.send(post(otherDeck), card("Untouched question", "Answer"));
        assertThat(newCardsLeftToday(owner, otherDeck)).isEqualTo(10);
        owner.send(get("/api/v1/cards/due"));

        var studied = jdbc.queryForList("""
            select c.id from cards c join decks d on d.id = c.deck_id
            where d.owner_id = ? and d.title = 'Studied deck' order by c.id
            """, Long.class, owner.id);
        assertThat(owner.rate(studied.getFirst(), 0).getResponse().getStatus()).isEqualTo(200);
        assertThat(newCardsLeftToday(owner, otherDeck)).isEqualTo(9);
        for (long cardId : studied.subList(1, 10)) {
            assertThat(owner.rate(cardId, 0).getResponse().getStatus()).isEqualTo(200);
        }
        var atLimit = body(owner.send(get(otherDeck))).get("progress");
        assertThat(atLimit.get("newCardsLeftToday").asInt()).isZero();
        assertThat(atLimit.get("newCards").asInt()).isEqualTo(1);

        assertThat(
            owner.send(delete(studiedDeck.substring(0, studiedDeck.length() - "/cards".length())))
                .getResponse()
                .getStatus())
            .isEqualTo(204);
        assertThat(newCardsLeftToday(owner, otherDeck)).isZero();
        now.updateAndGet(time -> time.plus(RECOVERY_WINDOW));
        assertThat(newCardsLeftToday(owner, otherDeck)).isEqualTo(10);
        now.updateAndGet(time -> time.plus(Duration.ofDays(1)));
        assertThat(newCardsLeftToday(owner, otherDeck)).isEqualTo(10);
    }

    private int newCardsLeftToday(Browser learner, String cardsPath) throws Exception {
        return body(learner.send(get(cardsPath))).get("progress").get("newCardsLeftToday").asInt();
    }

    @Test
    void deckPagesListDueCardsFirstUntilTheDeckIsPaused() throws Exception {
        var owner = new Browser();
        String path = owner.createDeck("Exam notes");
        owner.send(post(path + "/cards"), card("Unstarted question", "Answer"));
        long rated = owner.addRatedCard(path, "Capital city");
        LocalDate nextReview = jdbc
            .queryForObject("select next_review_date from schedules where card_id = ?", LocalDate.class, rated);

        var beforeDue = body(owner.send(get(path + "/cards")));
        assertThat(beforeDue.get("progress").get("dueCards").asInt()).isZero();
        assertThat(beforeDue.get("progress").get("newCards").asInt()).isEqualTo(1);
        assertThat(beforeDue.get("progress").get("nextReviewDate").asString()).isEqualTo(nextReview.toString());
        assertThat(beforeDue.get("dueCardIds").isEmpty()).isTrue();
        assertThat(beforeDue.get("items").get(0).get("question").asString()).isEqualTo("Unstarted question");

        now.set(nextReview.atStartOfDay(java.time.ZoneId.of("Asia/Manila")).toInstant());
        var onDueDate = body(owner.send(get(path + "/cards")));
        assertThat(onDueDate.get("progress").get("dueCards").asInt()).isEqualTo(1);
        assertThat(onDueDate.get("progress").get("nextReviewDate").isNull()).isTrue();
        assertThat(onDueDate.get("items").size()).isEqualTo(2);
        assertThat(onDueDate.get("dueCardIds").get(0).asString()).isEqualTo(Long.toString(rated));
        assertThat(onDueDate.get("items").get(0).get("question").asString()).isEqualTo("Capital city");
        var dueFirstPage = body(owner.send(get(path + "/cards?limit=1")));
        assertThat(dueFirstPage.get("nextCursor").asString()).isEqualTo("d" + rated);
        var restPage = body(owner.send(get(path + "/cards?limit=1&after=d" + rated)));
        assertThat(restPage.get("items").get(0).get("question").asString()).isEqualTo("Unstarted question");
        assertThat(restPage.get("nextCursor").isNull()).isTrue();
        for (String cursor : List.of("dx", "d", "0", "d0", "+5", "d٥", "99999999999999999999")) {
            assertThat(owner.send(get(path + "/cards?after=" + cursor)).getResponse().getStatus()).as(cursor)
                .isEqualTo(400);
        }

        assertThat(owner.send(put(path + "/archive")).getResponse().getStatus()).isEqualTo(204);
        var paused = body(owner.send(get(path + "/cards")));
        assertThat(paused.get("progress").get("dueCards").asInt()).isZero();
        assertThat(paused.get("progress").get("newCards").asInt()).isZero();
        assertThat(paused.get("progress").get("nextReviewDate").isNull()).isTrue();
        assertThat(paused.get("dueCardIds").isEmpty()).isTrue();
        assertThat(paused.get("items").get(0).get("question").asString()).isEqualTo("Unstarted question");
    }

    @Test
    void archivingAndRestoringPreservesDueDatesAndBlocksReviewsFromAnOpenTab(CapturedOutput output) throws Exception {
        var owner = new Browser();
        var other = new Browser();
        String path = owner.createDeck("Exam notes");
        String archive = path + "/archive";
        long cardId = owner.addRatedCard(path, "Capital city");
        owner.send(post(path + "/cards"), card("Unstarted question", "Answer"));
        final var schedule = jdbc.queryForMap("select * from schedules where card_id = ?", cardId);
        final var history = jdbc.queryForMap("select * from review_logs where card_id = ?", cardId);
        final long kept = owner.addRatedCard(owner.createDeck("Still studying"), "Unrelated");
        assertThat(other.send(put(archive)).getResponse().getStatus()).isEqualTo(404);
        assertThat(owner.send(put(archive)).getResponse().getStatus()).isEqualTo(204);
        assertThat(owner.send(put(archive)).getResponse().getStatus()).isEqualTo(204);
        now.set(Instant.parse("2027-01-01T00:00:00Z"));
        var today = body(owner.send(get("/api/v1/cards/due")));
        assertThat(today.get("totalCards").asInt()).isEqualTo(1);
        assertThat(today.at("/cards/0/id").asLong()).isEqualTo(kept);
        String topic = "deck-" + path.substring(path.lastIndexOf('/') + 1);
        var scoped = body(owner.send(get("/api/v1/cards/due").param("topic", topic).param("includeNew", "true")));
        assertThat(scoped.get("availableCards").asInt()).isZero();
        assertThat(owner.rate(cardId, 0).getResponse().getStatus()).isEqualTo(404);
        var archived = body(owner.send(get(path + "/cards")));
        assertThat(archived.at("/deck/archived").asBoolean()).isTrue();
        assertThat(archived.get("items").size()).isEqualTo(2);
        assertThat(other.send(delete(archive)).getResponse().getStatus()).isEqualTo(404);
        assertThat(owner.send(delete(archive)).getResponse().getStatus()).isEqualTo(204);
        assertThat(owner.send(delete(archive)).getResponse().getStatus()).isEqualTo(204);
        var restored = body(owner.send(get("/api/v1/cards/due").param("topic", topic).param("includeNew", "true")));
        assertThat(restored.get("dueCards").asInt()).isEqualTo(1);
        assertThat(restored.get("newCards").asInt()).isEqualTo(1);
        assertThat(restored.at("/cards/0/id").asLong()).isEqualTo(cardId);
        assertThat(jdbc.queryForMap("select * from schedules where card_id = ?", cardId)).isEqualTo(schedule);
        assertThat(jdbc.queryForMap("select * from review_logs where card_id = ?", cardId)).isEqualTo(history);
        assertThat(StructuredEvents.named(output, "deck.archived")).hasSize(1);
        assertThat(StructuredEvents.named(output, "deck.restored")).hasSize(1);
    }

    @Test
    void createRetriesAreScopedToTheirOwnerAndCannotRecreateDeletedMaterial() throws Exception {
        var owner = new Browser();
        var other = new Browser();
        var key = UUID.randomUUID().toString();
        var title = Map.of("title", "Finals");
        var deck = body(owner.send(post("/api/v1/decks").header("Idempotency-Key", key), title));
        var replay = body(owner.send(post("/api/v1/decks").header("Idempotency-Key", key), title));
        assertThat(replay).isEqualTo(deck);
        var independent = body(other.send(post("/api/v1/decks").header("Idempotency-Key", key), title));
        assertThat(independent.get("id")).isNotEqualTo(deck.get("id"));
        String deckPath = "/api/v1/decks/" + deck.get("id").asString();
        String path = deckPath + "/cards";
        var cardKey = UUID.randomUUID().toString();
        var draft = card("Capital", "City");
        var created = body(owner.send(post(path).header("Idempotency-Key", cardKey), draft));
        assertThat(body(owner.send(post(path).header("Idempotency-Key", cardKey), draft))).isEqualTo(created);
        assertThat(
            owner.send(post(path).header("Idempotency-Key", cardKey), card("Other", "City")).getResponse().getStatus())
            .isEqualTo(409);
        var corrected = card("Capital", "Edited city");
        var edited = body(
            owner.send(
                patch("/api/v1/cards/" + created.get("id").asString()).header("X-Content-Version", 1),
                corrected));
        assertThat(body(owner.send(post(path).header("Idempotency-Key", cardKey), draft))).isEqualTo(edited);
        assertThat(owner.send(post(path).header("Idempotency-Key", cardKey), corrected).getResponse().getStatus())
            .isEqualTo(409);
        var renamedTitle = Map.of("title", "After finals");
        var renamed = body(owner.send(patch(deckPath), renamedTitle));
        assertThat(body(owner.send(post("/api/v1/decks").header("Idempotency-Key", key), title))).isEqualTo(renamed);
        assertThat(
            owner.send(post("/api/v1/decks").header("Idempotency-Key", key), renamedTitle).getResponse().getStatus())
            .isEqualTo(409);
        owner.send(delete("/api/v1/cards/" + created.get("id").asString()));
        assertThat(owner.send(post(path).header("Idempotency-Key", cardKey), draft).getResponse().getStatus())
            .isEqualTo(409);
        owner.send(delete(deckPath));
        assertThat(owner.send(post("/api/v1/decks").header("Idempotency-Key", key), title).getResponse().getStatus())
            .isEqualTo(409);
        assertThat(store.storageUse(owner.id, now.get()).counted().decks()).isEqualTo(1);
    }

    @Test
    void bulkCardDeletionRequiresTheWholeConfirmedSelection(CapturedOutput output) throws Exception {
        var owner = new Browser();
        var deck = owner.createDeck("Selected cards");
        final long first = owner.addRatedCard(deck, PRIVATE_TEXT);
        long second = owner.addRatedCard(deck, "Second");
        long outsideDeck = owner.addRatedCard(owner.createDeck("Another deck"), "Outside");
        var other = new Browser();
        long foreign = other.addRatedCard(other.createDeck("Other learner"), "Foreign");
        var selected = body(owner.send(get(deck + "/cards"))).get("items");
        final var confirmed = List.of(selected.get(0), selected.get(1));
        String path = deck + "/cards/bulk-delete";

        for (long unavailable : List.of(outsideDeck, foreign)) {
            var mixed = List.of(selected.get(0), Map.of("id", Long.toString(unavailable), "contentVersion", 1));
            assertThat(owner.send(post(path), Map.of("cards", mixed)).getResponse().getStatus()).isEqualTo(404);
        }
        var duplicate = Map.of("cards", List.of(selected.get(0), selected.get(0)));
        assertThat(owner.send(post(path), duplicate).getResponse().getStatus()).isEqualTo(422);
        var stale = List.of(selected.get(0), Map.of("id", Long.toString(second), "contentVersion", 999));
        assertThat(owner.send(post(path), Map.of("cards", stale)).getResponse().getStatus()).isEqualTo(409);
        assertThat(rowsFor("review_logs", first)).isEqualTo(1);
        assertThat(rowsFor("schedules", second)).isEqualTo(1);
        assertThat(StructuredEvents.named(output, "card.deletion_scheduled")).isEmpty();

        assertThat(owner.send(post(path), Map.of("cards", confirmed)).getResponse().getStatus()).isEqualTo(204);
        assertThat(body(owner.send(get(deck + "/cards"))).get("items").isEmpty()).isTrue();
        var scheduled = assertOneCardDeletionEvent(output, "card.deletion_scheduled", "present", "pending_deletion", 2);
        assertThat(scheduled.at("/deck/id").asString()).isEqualTo(Long.toString(deckId(deck)));
        assertThat(rowsFor("review_logs", first)).isEqualTo(1);
        now.updateAndGet(time -> time.plus(RECOVERY_WINDOW));
        cleanup.purgeExpired();
        assertThat(rowsFor("review_logs", first)).isZero();
        assertThat(rowsFor("schedules", second)).isZero();
        assertThat(rowsFor("schedules", outsideDeck)).isEqualTo(1);
        assertThat(rowsFor("schedules", foreign)).isEqualTo(1);
        assertOneCardDeletionEvent(output, "card.deleted", "pending_deletion", "absent", 2);
        assertThat(output.getAll()).doesNotContain(PRIVATE_TEXT);
    }

    @Test
    void bulkDeletionCheckDistinguishesUnchangedChangedAndDeletedSelections(CapturedOutput output) throws Exception {
        var owner = new Browser();
        var deck = owner.createDeck("Check pending deletion");
        var card = owner.addRatedCard(deck, "Question to check");
        final var other = new Browser();
        final String path = deck + "/cards/bulk-delete";
        final var selection = Map.of("cards", List.of(Map.of("id", Long.toString(card), "contentVersion", 1)));
        assertThat(body(owner.send(post(path + "/check"), selection)).asString()).isEqualTo("UNCHANGED");
        assertThat(other.send(post(path + "/check"), selection).getResponse().getStatus()).isEqualTo(404);
        assertThat(
            owner.send(patch("/api/v1/cards/" + card).header("X-Content-Version", 1), card("Edited question", "Answer"))
                .getResponse()
                .getStatus())
            .isEqualTo(200);
        assertThat(body(owner.send(post(path + "/check"), selection)).asString()).isEqualTo("CHANGED");
        assertThat(rowsFor("review_logs", card)).isEqualTo(1);
        assertThat(StructuredEvents.named(output, "card.deletion_scheduled")).isEmpty();

        var updated = Map.of("cards", List.of(Map.of("id", Long.toString(card), "contentVersion", 2)));
        assertThat(owner.send(post(path), updated).getResponse().getStatus()).isEqualTo(204);
        assertThat(body(owner.send(post(path + "/check"), updated)).asString()).isEqualTo("DELETED");
        assertThat(StructuredEvents.named(output, "card.deletion_scheduled")).hasSize(1);
    }

    @Test
    void bulkCardPurgeCanRetryAfterRollingBackSchedulesAndHistory(CapturedOutput output) throws Exception {
        var owner = new Browser();
        final var deck = owner.createDeck("Blocked card deletion");
        final var first = owner.addRatedCard(deck, "The first card must stay");
        final var second = owner.addRatedCard(deck, "A blocked card");
        final var selection = body(owner.send(get(deck + "/cards"))).get("items");
        final var requestId = UUID.randomUUID();
        final var path = deck + "/cards/deletions";
        final var undo = path + "/" + requestId + "/undo";
        jdbc.execute("create table test_bulk_card_delete_guard (card_id bigint references cards(id))");
        try {
            jdbc.update("insert into test_bulk_card_delete_guard values (?)", second);
            assertThat(
                owner.send(post(path).header("Idempotency-Key", requestId), Map.of("cards", selection))
                    .getResponse()
                    .getStatus())
                .isEqualTo(200);
            now.updateAndGet(time -> time.plus(RECOVERY_WINDOW));
            assertThat(owner.send(post(undo)).getResponse().getStatus()).isEqualTo(410);
            cleanup.purgeExpired();
            assertThat(body(owner.send(get(deck + "/cards"))).get("items")).isEmpty();
            assertThat(body(owner.send(get("/api/v1/decks/deletions"))).get("cards")).isEmpty();
            assertThat(rowsFor("review_logs", first)).isEqualTo(1);
            assertThat(rowsFor("schedules", second)).isEqualTo(1);
            assertThat(StructuredEvents.named(output, "card.deleted")).isEmpty();
        } finally {
            jdbc.execute("drop table test_bulk_card_delete_guard");
        }
        cleanup.purgeExpired();
        assertThat(rowsFor("review_logs", first)).isZero();
        assertThat(rowsFor("schedules", second)).isZero();
        now.updateAndGet(time -> time.minusSeconds(1));
        assertThat(owner.send(post(undo)).getResponse().getStatus()).isEqualTo(410);
    }

    @Test
    void deletingCardsOrDecksRemovesOnlyTheirOwnReviewHistory(CapturedOutput output) throws Exception {
        var other = new Browser();
        final String keptDeckPath = other.createDeck("Kept");
        final long keptCard = other.addRatedCard(keptDeckPath, "Kept");
        var owner = new Browser();
        final String deckPath = owner.createDeck("Wrong handout");
        long firstCard = owner.addRatedCard(deckPath, "First");
        final long secondCard = owner.addRatedCard(deckPath, "Second");

        assertThat(owner.send(delete("/api/v1/cards/" + firstCard)).getResponse().getStatus()).isEqualTo(204);
        assertThat(owner.send(delete("/api/v1/cards/" + firstCard)).getResponse().getStatus()).isEqualTo(404);
        assertThat(
            List.of(
                rowsFor("review_logs", firstCard),
                rowsFor("schedules", firstCard),
                rowsFor("review_logs", secondCard)))
            .containsExactly(1L, 1L, 1L);
        assertThat(owner.rate(firstCard, 0).getResponse().getStatus()).isEqualTo(404);
        assertThat(body(owner.send(get(deckPath + "/cards"))).get("deck").get("cardCount").asLong()).isEqualTo(1);

        assertThat(owner.send(delete(deckPath)).getResponse().getStatus()).isEqualTo(204);
        assertThat(owner.send(delete(deckPath)).getResponse().getStatus()).isEqualTo(404);
        assertThat(rowsFor("review_logs", secondCard)).isEqualTo(1);
        assertThat(rowsFor("schedules", secondCard)).isEqualTo(1);
        now.updateAndGet(time -> time.plus(RECOVERY_WINDOW));
        cleanup.purgeExpired();
        assertThat(
            List.of(
                rowsFor("review_logs", firstCard),
                rowsFor("schedules", firstCard),
                rowsFor("review_logs", secondCard),
                rowsFor("schedules", secondCard)))
            .containsExactly(0L, 0L, 0L, 0L);
        assertThat(jdbc.queryForObject("select count(*) from decks where owner_id = ?", Integer.class, owner.id))
            .isZero();
        assertThat(body(owner.send(get("/api/v1/cards/due"))).get("totalCards").asInt()).isZero();
        assertThat(rowsFor("review_logs", keptCard)).isEqualTo(1);
        assertThat(rowsFor("schedules", keptCard)).isEqualTo(1);
        assertThat(body(other.send(get(keptDeckPath + "/cards"))).get("items").size()).isEqualTo(1);

        assertThat(StructuredEvents.named(output, "card.deletion_scheduled")).hasSize(1);
        assertThat(
            StructuredEvents.named(output, "deck.deleted")
                .stream()
                .filter(event -> owner.id.toString().equals(event.at("/actor/id").asString())))
            .hasSize(1);
    }

    @Test
    void accountLimitsHoldUnderConcurrentRequestsAndApplyPerLearner() throws Exception {
        var owner = new Browser();
        jdbc.update("""
            insert into decks(owner_id, title, created_at, updated_at)
            select ?, 'Deck ' || number, now(), now() from generate_series(1, ?) number
            """, owner.id, DeckService.MAX_DECKS_PER_LEARNER - 1);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            Callable<Integer> create = () -> owner.send(post("/api/v1/decks"), Map.of("title", "Last deck"))
                .getResponse()
                .getStatus();
            var results = workers.invokeAll(List.of(create, create));
            assertThat(List.of(results.get(0).get(), results.get(1).get())).containsExactlyInAnyOrder(201, 409);
        }
        var refused = owner.send(post("/api/v1/decks"), Map.of("title", "One too many"));
        assertThat(body(refused).get("reason").asString()).isEqualTo("DECK_LIMIT");

        long deck = jdbc.queryForObject("select min(id) from decks where owner_id = ?", Long.class, owner.id);
        jdbc.update("""
            insert into cards(deck_id, position, question, answer, created_at, updated_at)
            select ?, number, 'Question', 'Answer', now(), now() from generate_series(1, ?) number
            """, deck, DeckService.MAX_CARDS_PER_LEARNER);
        var fullAccount = owner.send(post("/api/v1/decks/" + deck + "/cards"), card("Question", "Answer"));
        assertThat(fullAccount.getResponse().getStatus()).isEqualTo(409);
        assertThat(body(fullAccount).get("reason").asString()).isEqualTo("CARD_LIMIT");

        var other = new Browser();
        String otherDeckPath = other.createDeck("Unaffected");
        assertThat(other.send(post(otherDeckPath + "/cards"), card("Question", "Answer")).getResponse().getStatus())
            .isEqualTo(201);
    }

    @Test
    void everyOperationNeedsSessionCsrfAndCurrentCredentials() throws Exception {
        assertThat(mvc.perform(get("/api/v1/decks")).andReturn().getResponse().getStatus()).isEqualTo(401);
        assertThat(mvc.perform(post("/api/v1/decks")).andReturn().getResponse().getStatus()).isEqualTo(403);
        var owner = new Browser();
        String deckPath = owner.createDeck("Protected");
        var withoutCsrf = post(deckPath + "/cards").contentType("application/json")
            .content(json.writeValueAsString(card("Question", "Answer")))
            .cookie(owner.cookies.get("SESSION"));
        assertThat(mvc.perform(withoutCsrf).andReturn().getResponse().getStatus()).isEqualTo(403);

        jdbc.update("update users set credential_version = credential_version + 1 where id = ?", owner.id);
        assertThat(owner.send(post(deckPath + "/cards"), card("Question", "Answer")).getResponse().getStatus())
            .isEqualTo(401);
        assertThat(body(new Browser().send(get("/api/v1/decks"))).get("items").isEmpty()).isTrue();
        assertThat(countedCards(owner)).isZero();
    }

    @Test
    void rolledBackChangesLeaveNoRowsAndNoSuccessEvents(CapturedOutput output) throws Exception {
        var owner = new Browser();
        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            var deck = store.createDeck(owner.id, new DeckTitle("Rolled back"), null);
            store.addCard(
                owner.id,
                Long.parseLong(deck.id()),
                new CardText("Question", "Answer", null, null, null),
                null);
            store.importCards(
                owner.id,
                Long.parseLong(deck.id()),
                new DeckStore.CardsToImport(
                    List.of(new CardText("Imported", "Answer", null, null, null)),
                    DeckStore.ImportOrigin.IMPORTED),
                UUID.randomUUID(),
                new DeckStore.InitialSchedule("profile", "{}"));
            status.setRollbackOnly();
        });
        assertThat(jdbc.queryForObject("select count(*) from decks where owner_id = ?", Integer.class, owner.id))
            .isZero();
        assertThat(
            jdbc.queryForObject(
                "select count(*) from deck_import_requests where owner_id = ?",
                Integer.class,
                owner.id))
            .isZero();
        assertThat(StructuredEvents.named(output, "deck.created")).isEmpty();
        assertThat(StructuredEvents.named(output, "card.created")).isEmpty();
        assertThat(StructuredEvents.named(output, "deck.cards_imported")).isEmpty();
    }

    @Test
    void eachCardBelongsToExactlyOneSetOrDeckAndSharedCardsStayProtected() throws Exception {
        var owner = new Browser();
        owner.createDeck("Constraint");
        long deck = jdbc.queryForObject("select id from decks where owner_id = ?", Long.class, owner.id);
        long shared = sharedCard();
        assertThatThrownBy(() -> jdbc.update("update cards set deck_id = ? where id = ?", deck, shared))
            .isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("update cards set set_id = null where id = ?", shared))
            .isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("delete from cards where id = ?", shared))
            .hasMessageContaining("retired, never deleted");
    }

    @Test
    void importedCardsSaveInPreviewOrderWithSchedulesAndAnExactRetryReturnsTheFirstResult(CapturedOutput output)
        throws Exception {
        var owner = new Browser();
        String deckPath = owner.createDeck("Philippine geography");
        owner.send(post(deckPath + "/cards"), card("Already here", "Answer"));
        String key = UUID.randomUUID().toString();
        String explanation = "The San Juanico Strait separates Samar and Leyte.";
        var rows = pasted(
            card("What is an archipelago?", "A group of islands."),
            Map.of(
                "question",
                "  What is a strait?  ",
                "answer",
                "A narrow channel\nbetween two seas.",
                "explanation",
                explanation),
            card("What is an isthmus? " + PRIVATE_TEXT, "A narrow strip of land."));

        var imported = owner.send(post(deckPath + "/import").header("Idempotency-Key", key), rows);
        assertThat(imported.getResponse().getStatus()).isEqualTo(201);
        assertThat(imported.getResponse().getHeader("Cache-Control")).contains("no-store");
        assertThat(body(imported).get("importedCards").asInt()).isEqualTo(3);
        var cards = body(owner.send(get(deckPath + "/cards"))).get("items");
        assertThat(cards.valueStream().map(item -> item.get("question").asString())).containsExactly(
            "Already here",
            "What is an archipelago?",
            "What is a strait?",
            "What is an isthmus? " + PRIVATE_TEXT);
        assertThat(cards.get(2).get("answer").asString()).isEqualTo("A narrow channel\nbetween two seas.");
        assertThat(cards.get(1).get("explanation").isNull()).isTrue();
        assertThat(cards.get(2).get("explanation").asString()).isEqualTo(explanation);
        assertThat(cards.get(3).get("explanation").isNull()).isTrue();
        assertThat(jdbc.queryForObject("""
            select count(*) from schedules s join cards c on c.id = s.card_id
            where s.user_id = ? and c.deck_id = ? and s.version = 0 and s.next_review_date is null
            """, Long.class, owner.id, deckId(deckPath))).isEqualTo(3);

        var retried = owner.send(post(deckPath + "/import").header("Idempotency-Key", key), rows);
        assertThat(retried.getResponse().getStatus()).isEqualTo(201);
        assertThat(body(retried)).isEqualTo(body(imported));
        String otherDeckPath = owner.createDeck("Other deck");
        var changedRows = pasted(card("What is an archipelago?", "Many islands."));
        var elsewhere = owner.send(post(otherDeckPath + "/import").header("Idempotency-Key", key), rows);
        var changed = owner.send(post(deckPath + "/import").header("Idempotency-Key", key), changedRows);
        assertThat(List.of(elsewhere, changed)).allSatisfy(refused -> {
            assertThat(refused.getResponse().getStatus()).isEqualTo(409);
            assertThat(body(refused).get("reason").asString()).isEqualTo("CREATE_CONFLICT");
        });
        assertThat(countedCards(owner)).isEqualTo(4);

        var events = StructuredEvents.named(output, "deck.cards_imported");
        assertThat(events).hasSize(1);
        assertThat(events.getFirst().at("/state/from").asLong()).isEqualTo(1);
        assertThat(events.getFirst().at("/state/to").asLong()).isEqualTo(4);
        assertThat(output.getOut()).doesNotContain(PRIVATE_TEXT);
    }

    @Test
    void importEventCountsOnlyCardsVisibleInTheDeck(CapturedOutput output) throws Exception {
        var owner = new Browser();
        String deck = owner.createDeck("Import after deletion");
        String hidden = body(owner.send(post(deck + "/cards"), card("Deleted", "Answer"))).get("id").asString();
        assertThat(owner.send(delete("/api/v1/cards/" + hidden)).getResponse().getStatus()).isEqualTo(204);

        var imported = owner.send(
            post(deck + "/import").header("Idempotency-Key", UUID.randomUUID()),
            pasted(card("Imported", "Answer")));
        assertThat(imported.getResponse().getStatus()).isEqualTo(201);
        var events = StructuredEvents.named(output, "deck.cards_imported");
        assertThat(events).hasSize(1);
        assertThat(events.getFirst().at("/state/from").asLong()).isZero();
        assertThat(events.getFirst().at("/state/to").asLong()).isEqualTo(1);
    }

    @Test
    void overlappingConfirmationsOfOneImportCreateEachCardOnce(CapturedOutput output) throws Exception {
        var owner = new Browser();
        String deckPath = owner.createDeck("Overlap");
        String key = UUID.randomUUID().toString();
        var rows = pasted(card("First", "1"), card("Second", "2"));
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            Callable<MvcResult> confirm = () -> owner
                .send(post(deckPath + "/import").header("Idempotency-Key", key), rows);
            var results = workers.invokeAll(List.of(confirm, confirm));
            for (var result : results) {
                assertThat(result.get().getResponse().getStatus()).isEqualTo(201);
                assertThat(body(result.get()).get("importedCards").asInt()).isEqualTo(2);
            }
        }
        assertThat(countedCards(owner)).isEqualTo(2);
        assertThat(StructuredEvents.named(output, "deck.cards_imported")).hasSize(1);
    }

    @Test
    void separateImportsRacingForTheLastFreeCardSaveOnlyOne() throws Exception {
        var owner = new Browser();
        String deckPath = owner.createDeck("Last slot");
        jdbc.update("""
            insert into cards(deck_id, position, question, answer, created_at, updated_at)
            select ?, number, 'Question', 'Answer', now(), now() from generate_series(1, ?) number
            """, deckId(deckPath), DeckService.MAX_CARDS_PER_LEARNER - 1);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            Callable<Integer> confirm = () -> owner
                .send(post(deckPath + "/import").header("Idempotency-Key", UUID.randomUUID()), pasted(card("Q", "A")))
                .getResponse()
                .getStatus();
            var results = workers.invokeAll(List.of(confirm, confirm));
            assertThat(List.of(results.get(0).get(), results.get(1).get())).containsExactlyInAnyOrder(201, 409);
        }
        assertThat(countedCards(owner)).isEqualTo(DeckService.MAX_CARDS_PER_LEARNER);
    }

    @Test
    void importsSaveNothingPastTheCardLimitAndAnExactRetryStillSucceedsAtTheLimit() throws Exception {
        var owner = new Browser();
        String deckPath = owner.createDeck("Nearly full");
        jdbc.update("""
            insert into cards(deck_id, position, question, answer, created_at, updated_at)
            select ?, number, 'Question', 'Answer', now(), now() from generate_series(1, ?) number
            """, deckId(deckPath), DeckService.MAX_CARDS_PER_LEARNER - 1);

        var tooMany = owner.send(
            post(deckPath + "/import").header("Idempotency-Key", UUID.randomUUID().toString()),
            pasted(card("One", "1"), card("Two", "2")));
        assertThat(tooMany.getResponse().getStatus()).isEqualTo(409);
        assertThat(body(tooMany).get("reason").asString()).isEqualTo("CARD_LIMIT");
        assertThat(body(tooMany).get("availableCards").asInt()).isEqualTo(1);
        assertThat(countedCards(owner)).isEqualTo(DeckService.MAX_CARDS_PER_LEARNER - 1);

        String key = UUID.randomUUID().toString();
        var lastCard = pasted(card("Last", "Card"));
        var first = owner.send(post(deckPath + "/import").header("Idempotency-Key", key), lastCard);
        assertThat(first.getResponse().getStatus()).isEqualTo(201);
        var retried = owner.send(post(deckPath + "/import").header("Idempotency-Key", key), lastCard);
        assertThat(retried.getResponse().getStatus()).isEqualTo(201);
        assertThat(body(retried)).isEqualTo(body(first));
        var library = body(owner.send(get("/api/v1/decks"))).get("items");
        assertThat(library.get(0).get("cardCount").asLong()).isEqualTo(DeckService.MAX_CARDS_PER_LEARNER);
        var full = owner
            .send(post(deckPath + "/import").header("Idempotency-Key", UUID.randomUUID().toString()), lastCard);
        assertThat(body(full).get("availableCards").asInt()).isZero();
    }

    @Test
    void cardTextStopsAtTheExactByteBudgetForAddsAndImports(CapturedOutput output) throws Exception {
        var owner = new Browser();
        var deck = owner.createDeck("Long notes");
        final var mixedBytes = card("語".repeat(3), "é🙂");
        fillCardText(deck, DeckService.MAX_TEXT_BYTES_PER_LEARNER - 15);

        var importKey = UUID.randomUUID();
        var oneByteOver = pasted(card("語".repeat(3), "é🙂" + "x"));
        var refused = owner.send(post(deck + "/import").header("Idempotency-Key", importKey), oneByteOver);
        assertThat(refused.getResponse().getStatus()).isEqualTo(409);
        assertThat(body(refused).get("reason").asString()).isEqualTo("TEXT_LIMIT");
        assertThat(body(refused).has("retryAfterSeconds")).isFalse();
        assertThat(receiptsFor("deck_import_requests", owner)).isZero();

        var atTheLimit = post(deck + "/import");
        var saved = owner.send(atTheLimit.header("Idempotency-Key", importKey), pasted(mixedBytes));
        assertThat(saved.getResponse().getStatus()).isEqualTo(201);
        var retried = owner.send(post(deck + "/import").header("Idempotency-Key", importKey), pasted(mixedBytes));
        assertThat(body(retried)).isEqualTo(body(saved));
        assertThat(store.storageUse(owner.id, now.get()).counted().textBytes())
            .isEqualTo(DeckService.MAX_TEXT_BYTES_PER_LEARNER);

        var addKey = UUID.randomUUID();
        var add = owner.send(post(deck + "/cards").header("Idempotency-Key", addKey), card(PRIVATE_TEXT, "A"));
        assertThat(body(add).get("reason").asString()).isEqualTo("TEXT_LIMIT");
        assertThat(receiptsFor("deck_creation_requests", owner)).isZero();
        jdbc.update("delete from cards where deck_id = ? and length(explanation) = 1998", deckId(deck));
        var addedLater = owner.send(post(deck + "/cards").header("Idempotency-Key", addKey), card(PRIVATE_TEXT, "A"));
        assertThat(addedLater.getResponse().getStatus()).isEqualTo(201);
        assertThat(output.getAll()).doesNotContain(PRIVATE_TEXT);
        var refusals = StructuredEvents.named(output, "account.limit_reached");
        assertThat(refusals).hasSize(2);
        assertThat(refusals.getFirst().at("/event/action").asString()).isEqualTo("card.import");
        assertThat(refusals.getLast().at("/event/action").asString()).isEqualTo("card.add");
        assertThat(refusals.getLast().at("/actor/id").asString()).isEqualTo(owner.id.toString());
        assertThat(refusals.getLast().at("/limit/name").asString()).isEqualTo("card_text");
        assertThat(refusals.getLast().at("/limit/used").asLong()).isEqualTo(DeckService.MAX_TEXT_BYTES_PER_LEARNER);
        assertThat(refusals.getLast().at("/limit/requested").asLong()).isEqualTo(PRIVATE_TEXT.length() + 1L);
    }

    @Test
    void accountsOverTheTextBudgetKeepEveryChangeThatAddsNoText() throws Exception {
        var owner = new Browser();
        var deck = owner.createDeck("Already over");
        var card = body(owner.send(post(deck + "/cards"), card("Four", "Answer")));
        final var path = "/api/v1/cards/" + card.get("id").asString();
        fillCardText(deck, DeckService.MAX_TEXT_BYTES_PER_LEARNER);

        owner.send(get("/api/v1/cards/due"));
        assertThat(owner.rate(card.get("id").asLong(), 0).getResponse().getStatus()).isEqualTo(200);
        assertThat(owner.edit(path, 1, card("Fives", "Answer")).getResponse().getStatus()).isEqualTo(409);
        assertThat(body(owner.edit(path, 9, card("Fives", "Answer"))).get("reason").asString()).isEqualTo("STALE_CARD");
        assertThat(owner.edit(path, 1, card("Five", "Answer")).getResponse().getStatus()).isEqualTo(200);
        assertThat(owner.edit(path, 2, card("Six", "Answer")).getResponse().getStatus()).isEqualTo(200);
        owner.createDeck("Another deck");
        assertThat(owner.send(patch(deck), Map.of("title", "Renamed")).getResponse().getStatus()).isEqualTo(200);
        assertThat(owner.send(delete(path)).getResponse().getStatus()).isEqualTo(204);
    }

    @Test
    void twoSavesAtOnceCannotPassTheTextBudgetTogether() throws Exception {
        var owner = new Browser();
        var deck = owner.createDeck("Two tabs");
        fillCardText(deck, DeckService.MAX_TEXT_BYTES_PER_LEARNER - 100);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            Callable<Integer> add = () -> owner.send(post(deck + "/cards"), card("q".repeat(50), "a".repeat(20)))
                .getResponse()
                .getStatus();
            var saves = workers.invokeAll(List.of(add, add));
            assertThat(List.of(saves.get(0).get(10, TimeUnit.SECONDS), saves.get(1).get(10, TimeUnit.SECONDS)))
                .containsExactlyInAnyOrder(201, 409);
        }
    }

    @Test
    void deletedTextCountsUntilItsWindowEndsAndIsThenErasedByTheSaveThatNeedsItsRoom(CapturedOutput output)
        throws Exception {
        var owner = new Browser();
        final var kept = owner.createDeck("Kept");
        final var small = body(owner.send(post(kept + "/cards"), card("Small", "Card")));
        final var smallCard = "/api/v1/cards/" + small.get("id").asString();
        final var deletedDeck = owner.createDeck("Deleted deck");
        final var ratedCard = owner.addRatedCard(deletedDeck, "Rated");
        final var deletedCards = owner.createDeck("Deleted cards");
        final var other = new Browser();
        final var otherCard = other.addRatedCard(other.createDeck("Another learner"), "Also expired");
        other.send(delete("/api/v1/cards/" + otherCard));
        fillCardText(deletedDeck, 2_000_000);
        fillCardText(deletedCards, 2_990_000);
        for (var card : body(owner.send(get(deletedCards + "/cards"))).get("items")) {
            assertThat(owner.send(delete("/api/v1/cards/" + card.get("id").asString())).getResponse().getStatus())
                .isEqualTo(204);
        }
        var firstHour = Duration.ofHours(1);
        now.updateAndGet(time -> time.plus(firstHour));
        assertThat(owner.send(delete(deletedDeck)).getResponse().getStatus()).isEqualTo(204);

        var longCards = pasted(longCard(2_000), longCard(2_000), longCard(2_000), longCard(2_000), longCard(2_000));
        var waits = owner.send(post(kept + "/import").header("Idempotency-Key", UUID.randomUUID()), longCards);
        assertThat(body(waits).get("reason").asString()).isEqualTo("TEXT_LIMIT");
        assertThat(body(waits).get("retryAfterSeconds").asLong())
            .isEqualTo(RECOVERY_WINDOW.minus(firstHour).toSeconds());

        now.updateAndGet(time -> time.plus(RECOVERY_WINDOW));
        assertThat(owner.edit(smallCard, 9, card("Smaller", "Card")).getResponse().getStatus()).isEqualTo(409);
        assertThat(owner.edit(smallCard, 1, card("Smaller", "Card")).getResponse().getStatus()).isEqualTo(200);
        assertThat(StructuredEvents.named(output, "account.expired_deletions_cleared")).isEmpty();
        assertThat(rowsFor("review_logs", ratedCard)).isEqualTo(1);

        var saved = owner.send(post(kept + "/import").header("Idempotency-Key", UUID.randomUUID()), longCards);
        assertThat(saved.getResponse().getStatus()).isEqualTo(201);
        var use = store.storageUse(owner.id, now.get());
        assertThat(use.stored()).isEqualTo(use.counted());
        assertThat(use.stored().decks()).isEqualTo(2);
        assertThat(rowsFor("review_logs", ratedCard)).isZero();
        assertThat(rowsFor("schedules", ratedCard)).isZero();
        assertThat(rowsFor("review_logs", otherCard)).isEqualTo(1);
        var cleared = StructuredEvents.named(output, "account.expired_deletions_cleared");
        assertThat(cleared).hasSize(1);
        assertThat(cleared.getFirst().at("/deletion/count").asInt()).isEqualTo(21);
        assertThat(cleared.getFirst().at("/deck/count").asInt()).isEqualTo(1);
        now.updateAndGet(time -> time.plus(RECOVERY_WINDOW));
        cleanup.purgeExpired();
        assertThat(countedCards(owner)).isEqualTo(use.counted().cards());
    }

    @Test
    void anImportPastBothLimitsNamesTheCardLimit() throws Exception {
        var owner = new Browser();
        var deck = owner.createDeck("Both limits");
        fillCardText(deck, DeckService.MAX_TEXT_BYTES_PER_LEARNER);
        jdbc.update("""
            insert into cards(deck_id, position, question, answer, created_at, updated_at)
            select ?, number, 'Q', 'A', now(), now() from generate_series(2501, ?) number
            """, deckId(deck), DeckService.MAX_CARDS_PER_LEARNER);
        var refused = owner
            .send(post(deck + "/import").header("Idempotency-Key", UUID.randomUUID()), pasted(card("Q", "A")));
        assertThat(body(refused).get("reason").asString()).isEqualTo("CARD_LIMIT");
        assertThat(body(refused).get("availableCards").asLong()).isZero();
    }

    @Test
    void creatingDecksErasesExpiredDeletedDecksOnlyWhenTheyTakeTheLastPlaces() throws Exception {
        var owner = new Browser();
        final var kept = owner.createDeck("Kept");
        var expired = owner.createDeck("Expired");
        assertThat(owner.send(delete(expired)).getResponse().getStatus()).isEqualTo(204);
        now.updateAndGet(time -> time.plus(RECOVERY_WINDOW));
        jdbc.update("""
            insert into decks(owner_id, title, created_at, updated_at)
            select owner_id, 'Deck ' || number, now(), now() from decks, generate_series(1, ?) number where id = ?
            """, DeckService.MAX_DECKS_PER_LEARNER - 3, deckId(kept));
        owner.createDeck("Fills the last stored place");
        assertThat(store.storageUse(owner.id, now.get()).stored().decks()).isEqualTo(DeckService.MAX_DECKS_PER_LEARNER);
        owner.createDeck("Takes the expired place");
        assertThat(store.storageUse(owner.id, now.get()).stored().decks()).isEqualTo(DeckService.MAX_DECKS_PER_LEARNER);
    }

    @Test
    void addingCardsErasesExpiredDeletedCardsThatFillTheCardLimit() throws Exception {
        var owner = new Browser();
        var deck = owner.createDeck("Short cards");
        final var expired = owner.addRatedCard(deck, "Expired");
        owner.send(delete("/api/v1/cards/" + expired));
        now.updateAndGet(time -> time.plus(RECOVERY_WINDOW));
        jdbc.update("""
            insert into cards(deck_id, position, question, answer, created_at, updated_at)
            select ?, number, 'Q', 'A', now(), now() from generate_series(2, ?) number
            """, deckId(deck), DeckService.MAX_CARDS_PER_LEARNER);

        assertThat(owner.send(post(deck + "/cards"), card("Last", "Place")).getResponse().getStatus()).isEqualTo(201);
        var use = store.storageUse(owner.id, now.get());
        assertThat(use.stored()).isEqualTo(use.counted());
        assertThat(use.stored().cards()).isEqualTo(DeckService.MAX_CARDS_PER_LEARNER);
        assertThat(rowsFor("review_logs", expired)).isZero();
    }

    @Test
    void clearingExpiredDeletionsKeepsTheAceAndStudyDays() throws Exception {
        var owner = new Browser();
        var deck = owner.createDeck("Aces");
        final var ace = owner.addRatedCard(deck, "Known for a long time");
        jdbc.update("""
            update review_logs set next_review_date = local_review_date + 365,
                recommended_review_date = local_review_date + 365 where card_id = ?
            """, ace);
        owner.send(delete("/api/v1/cards/" + ace));
        now.updateAndGet(time -> time.plus(RECOVERY_WINDOW));
        fillCardText(deck, DeckService.MAX_TEXT_BYTES_PER_LEARNER - 10);
        assertThat(owner.send(post(deck + "/cards"), card("Exact", "Limit")).getResponse().getStatus()).isEqualTo(201);
        assertThat(rowsFor("review_logs", ace)).isZero();
        assertThat(jdbc.queryForList("select aces from kept_card_counts where user_id = ?", Integer.class, owner.id))
            .containsExactly(1);
        var deckSummary = get("/api/v1/cards/due").param("topic", "deck-" + deck.substring(deck.lastIndexOf('/') + 1))
            .param("summaryOnly", "true");
        assertThat(body(owner.send(deckSummary)).get("daysStudied").asInt()).isEqualTo(1);
    }

    @Test
    void refusedSavesEraseNoExpiredDeletions() throws Exception {
        var owner = new Browser();
        var deck = owner.createDeck("Full again");
        final var expired = owner.addRatedCard(deck, "Expired");
        final var small = body(owner.send(post(deck + "/cards"), card("Q", "A"))).get("id").asString();
        owner.send(delete("/api/v1/cards/" + expired));
        now.updateAndGet(time -> time.plus(RECOVERY_WINDOW));
        fillCardText(deck, DeckService.MAX_TEXT_BYTES_PER_LEARNER - 12);

        var stale = owner.edit("/api/v1/cards/" + small, 9, card("Longer", "A"));
        assertThat(body(stale).get("reason").asString()).isEqualTo("STALE_CARD");
        var tooLong = owner.send(post(deck + "/cards"), card("Eleven byt", "e"));
        assertThat(body(tooLong).get("reason").asString()).isEqualTo("TEXT_LIMIT");
        assertThat(rowsFor("review_logs", expired)).isEqualTo(1);

        assertThat(owner.edit("/api/v1/cards/" + small, 1, card("Longer", "A")).getResponse().getStatus())
            .isEqualTo(200);
        assertThat(rowsFor("review_logs", expired)).isZero();
    }

    @Test
    void deletionsStopAtTheDailyLimitWhileUndoAndRetriesStillWork(CapturedOutput output) throws Exception {
        var owner = new Browser();
        final var kept = owner.createDeck("Kept");
        final var keptCard = body(owner.send(post(kept + "/cards"), card("Kept", "Card"))).get("id").asString();
        var deck = owner.createDeck("Delete and undo");
        jdbc.update("""
            insert into cards(deck_id, position, question, answer, created_at, updated_at)
            select ?, number, 'Question', 'Answer', now(), now() from generate_series(1, ?) number
            """, deckId(deck), DeckService.MAX_CARDS_PER_LEARNER - 1);
        var selection = Map.of(
            "cards",
            jdbc.query(
                "select id from cards where deck_id = ?",
                (row, _) -> Map.of("id", row.getString("id"), "contentVersion", 1),
                deckId(deck)));
        var deletions = deck + "/cards/deletions";
        var firstRound = UUID.randomUUID();
        assertThat(owner.deleteAs(firstRound, deletions, selection)).isEqualTo(200);
        assertThat(owner.send(post(deletions + "/" + firstRound + "/undo")).getResponse().getStatus()).isEqualTo(200);
        var secondRound = UUID.randomUUID();
        assertThat(owner.deleteAs(secondRound, deletions, selection)).isEqualTo(200);
        now.updateAndGet(time -> time.plusSeconds(1));
        for (String title : List.of("Second to last", "Last allowed")) {
            assertThat(owner.send(delete(owner.createDeck(title))).getResponse().getStatus()).isEqualTo(204);
        }

        var target = Map.of("id", String.valueOf(deckId(kept)), "title", "Kept", "archived", false);
        final var bulk = Map.of("action", "DELETE", "decks", List.of(target));
        final var cardTarget = Map.of("cards", List.of(Map.of("id", keptCard, "contentVersion", 1)));
        final var deckRequest = UUID.randomUUID();
        for (var refused : List.of(
            owner.send(delete(kept)),
            owner.send(post("/api/v1/decks/bulk"), bulk),
            owner.send(post("/api/v1/decks/deletions").header("Idempotency-Key", deckRequest), bulk),
            owner.send(delete("/api/v1/cards/" + keptCard)),
            owner.send(post(kept + "/cards/bulk-delete"), cardTarget))) {
            assertThat(refused.getResponse().getStatus()).isEqualTo(503);
            assertThat(body(refused).get("reason").asString()).isEqualTo("DELETION_UNAVAILABLE");
        }
        var refusals = StructuredEvents.named(output, "account.limit_reached");
        assertThat(refusals).hasSize(5);
        assertThat(refusals.getFirst().at("/event/action").asString()).isEqualTo("deck.delete");
        assertThat(refusals.getLast().at("/event/action").asString()).isEqualTo("card.delete");
        assertThat(refusals.getLast().at("/limit/name").asString()).isEqualTo("deletions");
        assertThat(refusals.getLast().at("/limit/used").asInt()).isEqualTo(DeckService.MAX_DELETIONS_PER_DAY);

        assertThat(owner.deleteAs(secondRound, deletions, selection)).isEqualTo(200);
        assertThat(owner.send(post(deletions + "/" + secondRound + "/undo")).getResponse().getStatus()).isEqualTo(200);
        now.updateAndGet(time -> time.plus(RECOVERY_WINDOW).minusSeconds(2));
        assertThat(owner.deleteAs(deckRequest, "/api/v1/decks/deletions", bulk)).isEqualTo(503);
        now.updateAndGet(time -> time.plusSeconds(1));
        assertThat(owner.deleteAs(deckRequest, "/api/v1/decks/deletions", bulk)).isEqualTo(200);
    }

    @Test
    void deletedCardsInsideDeletedDecksStillCountTowardTheDailyLimit() throws Exception {
        var owner = new Browser();
        var deck = owner.createDeck("Emptied, then deleted");
        jdbc.update("""
            insert into card_deletions(deck_id, request_id, card_ids, request_hash, deleted_at, undo_until, restored_at)
            select ?, gen_random_uuid(), array(select generate_series(1, 5000)::bigint), sha256('x'), ?, ?, ?
            from generate_series(1, 2)
            """, deckId(deck), at(now.get()), at(now.get().plus(RECOVERY_WINDOW)), at(now.get()));
        jdbc.update(
            "update card_deletions set card_ids = card_ids[2:] where request_id = (select request_id "
                + "from card_deletions where deck_id = ? limit 1)",
            deckId(deck));
        assertThat(owner.send(delete(deck)).getResponse().getStatus()).isEqualTo(204);
        var next = owner.createDeck("Next");
        assertThat(owner.send(delete(next)).getResponse().getStatus()).isEqualTo(503);
    }

    @Test
    void importsCheckEveryRowAndTheTwoHundredCardLimitBeforeSavingAny(CapturedOutput output) throws Exception {
        var owner = new Browser();
        String deckPath = owner.createDeck("Checked");
        var tooLong = card("Question", "a".repeat(191));
        var refusedImports = List.of(
            Map.of("cards", List.of()),
            pasted(card("Question", "Answer"), card("No answer", "  ")),
            pasted(card("Question", "Answer"), tooLong),
            pasted(card("Null\0character", "Answer")),
            Map.of(
                "cards",
                java.util.stream.IntStream.rangeClosed(1, DeckService.MAX_CARDS_PER_IMPORT + 1)
                    .mapToObj(number -> card("Question " + number, "Answer"))
                    .toList()));
        for (var rows : refusedImports) {
            var refused = owner.send(post(deckPath + "/import").header("Idempotency-Key", UUID.randomUUID()), rows);
            assertThat(refused.getResponse().getStatus()).isEqualTo(422);
        }
        var withoutKey = owner.send(post(deckPath + "/import"), pasted(card("Question", "Answer")));
        assertThat(withoutKey.getResponse().getStatus()).isEqualTo(400);
        assertThat(countedCards(owner)).isZero();
        assertThat(StructuredEvents.named(output, "deck.cards_imported")).isEmpty();

        var largest = Map.of(
            "cards",
            java.util.stream.IntStream.rangeClosed(1, DeckService.MAX_CARDS_PER_IMPORT)
                .mapToObj(number -> card("Question " + number, "a".repeat(190)))
                .toList());
        var accepted = owner.send(post(deckPath + "/import").header("Idempotency-Key", UUID.randomUUID()), largest);
        assertThat(body(accepted).get("importedCards").asInt()).isEqualTo(DeckService.MAX_CARDS_PER_IMPORT);
    }

    @Test
    void oversizedJsonBodiesAreRefusedLikeMalformedJsonAndTheLargestImportStillFits() throws Exception {
        var owner = new Browser();
        String deckPath = owner.createDeck("Oversized");
        int malformed = owner.send(importBody(deckPath, "{\"cards\":[")).getResponse().getStatus();
        assertThat(malformed).isEqualTo(400);
        var oversized = List.of(
            "{\"cards\":[{\"question\":\"" + "a".repeat(9_000_000) + "\",\"answer\":\"Answer\"}]}",
            "{\"cards\":[" + "{},".repeat(60_000) + "{}]}");
        for (String body : oversized) {
            assertThat(owner.send(importBody(deckPath, body)).getResponse().getStatus()).isEqualTo(malformed);
        }
        assertThat(countedCards(owner)).isZero();

        String threeUtf8Bytes = "語";
        var largest = Map.of(
            "cards",
            java.util.stream.IntStream.rangeClosed(1, DeckService.MAX_CARDS_PER_IMPORT).mapToObj(number -> {
                String prefix = Integer.toString(number);
                return Map.of(
                    "question",
                    prefix + threeUtf8Bytes.repeat(CardText.MAX_QUESTION - prefix.length()),
                    "answer",
                    threeUtf8Bytes.repeat(CardText.MAX_ANSWER),
                    "explanation",
                    threeUtf8Bytes.repeat(CardText.MAX_EXPLANATION),
                    "memoryHook",
                    threeUtf8Bytes.repeat(CardText.MAX_MEMORY_HOOK),
                    "source",
                    threeUtf8Bytes.repeat(CardText.MAX_SOURCE));
            }).toList());
        var accepted = owner.send(post(deckPath + "/import").header("Idempotency-Key", UUID.randomUUID()), largest);
        assertThat(body(accepted).get("importedCards").asInt()).isEqualTo(DeckService.MAX_CARDS_PER_IMPORT);
    }

    @Test
    void replaysAnImportSavedBeforeTheAnswerLimitChanged() throws Exception {
        var owner = new Browser();
        String deckPath = owner.createDeck("Imported earlier");
        long deckId = Long.parseLong(deckPath.substring(deckPath.lastIndexOf('/') + 1));
        UUID key = UUID.randomUUID();
        String previousAnswer = "a".repeat(300);
        new TransactionTemplate(transactions).executeWithoutResult(
            status -> store.importCards(
                owner.id,
                deckId,
                new DeckStore.CardsToImport(
                    List.of(new CardText("Earlier question", previousAnswer, null, null, null)),
                    DeckStore.ImportOrigin.IMPORTED),
                key,
                new DeckStore.InitialSchedule("profile", "{}")));

        var rows = pasted(card("Earlier question", previousAnswer));
        var replay = owner.send(post(deckPath + "/import").header("Idempotency-Key", key), rows);
        assertThat(body(replay).get("importedCards").asInt()).isEqualTo(1);
        var fresh = owner.send(post(deckPath + "/import").header("Idempotency-Key", UUID.randomUUID()), rows);
        assertThat(fresh.getResponse().getStatus()).isEqualTo(422);
        assertThat(countedCards(owner)).isEqualTo(1);
    }

    @Test
    void importsReachOnlyTheSignedInLearnersOwnDecks() throws Exception {
        var owner = new Browser();
        String deckPath = owner.createDeck("Owner's deck");
        var other = new Browser();
        String key = UUID.randomUUID().toString();
        var rows = pasted(card("Question", "Answer"));

        var intoOwnersDeck = other.send(post(deckPath + "/import").header("Idempotency-Key", key), rows);
        assertThat(intoOwnersDeck.getResponse().getStatus()).isEqualTo(404);
        assertThat(body(intoOwnersDeck).get("reason").asString()).isEqualTo("NOT_FOUND");
        var namingOwner = other.send(
            post(other.createDeck("Other's deck") + "/import").header("Idempotency-Key", key)
                .header("X-Revue-Learner", owner.username),
            rows);
        assertThat(namingOwner.getResponse().getStatus()).isEqualTo(403);
        assertThat(countedCards(other)).isZero();

        var ownImport = owner.send(post(deckPath + "/import").header("Idempotency-Key", key), rows);
        assertThat(ownImport.getResponse().getStatus()).isEqualTo(201);
        assertThat(countedCards(owner)).isEqualTo(1);
        var csrfless = post(deckPath + "/import").header("Idempotency-Key", UUID.randomUUID())
            .contentType("application/json")
            .content(json.writeValueAsString(rows))
            .cookie(owner.cookies.get("SESSION"));
        assertThat(mvc.perform(csrfless).andReturn().getResponse().getStatus()).isEqualTo(403);
        assertThat(countedCards(owner)).isEqualTo(1);
    }

    @Test
    void importedCardsEnterTodayUnderTheAllowanceAndReturnOnTheirManilaDate() throws Exception {
        var owner = new Browser();
        String deckPath = owner.createDeck("Small deck");
        var imported = owner.send(
            post(deckPath + "/import").header("Idempotency-Key", UUID.randomUUID()),
            pasted(card("Imported 1", "Answer"), card("Imported 2", "Answer")));
        assertThat(imported.getResponse().getStatus()).isEqualTo(201);

        var queue = body(owner.send(get("/api/v1/cards/due")));
        assertThat(queue.get("newCards").asInt()).isEqualTo(2);
        long firstCard = queue.get("cards").get(0).get("id").asLong();
        assertThat(queue.get("cards").get(0).get("question").asString()).isEqualTo("Imported 1");
        var rated = owner.rate(firstCard, 0);
        assertThat(rated.getResponse().getStatus()).isEqualTo(200);
        LocalDate nextReview = LocalDate.parse(body(rated).get("nextReviewDate").asString());
        assertThat(nextReview).isAfter(LocalDate.of(2026, 11, 16));

        now.set(nextReview.atStartOfDay(java.time.ZoneId.of("Asia/Manila")).toInstant().minusSeconds(1));
        var dayBefore = body(owner.send(get("/api/v1/cards/due")));
        assertThat(dayBefore.get("dueCards").asInt()).isZero();
        now.set(nextReview.atStartOfDay(java.time.ZoneId.of("Asia/Manila")).toInstant());
        var onNextDate = body(owner.send(get("/api/v1/cards/due")));
        assertThat(onNextDate.get("dueCards").asInt()).isEqualTo(1);
        assertThat(onNextDate.get("cards").get(0).get("id").asLong()).isEqualTo(firstCard);
    }

    @Test
    void importedCardsWaitInTheDeckWhenTodaysNewCardAllowanceIsUsed() throws Exception {
        var owner = new Browser();
        String studiedPath = owner.createDeck("Studied today");
        for (int number = 1; number <= 10; number++) {
            owner.addRatedCard(studiedPath, "Studied " + number);
        }
        String deckPath = owner.createDeck("Imported later");
        owner.send(
            post(deckPath + "/import").header("Idempotency-Key", UUID.randomUUID()),
            pasted(card("Waiting", "Answer")));

        var today = body(owner.send(get("/api/v1/cards/due")));
        assertThat(today.get("newCards").asInt()).isZero();
        assertThat(today.get("cards").isEmpty()).isTrue();
        assertThat(body(owner.send(get(deckPath + "/cards"))).get("deck").get("cardCount").asLong()).isEqualTo(1);

        now.set(Instant.parse("2026-11-16T16:00:00Z"));
        assertThat(body(owner.send(get("/api/v1/cards/due"))).get("newCards").asInt()).isEqualTo(1);
    }

    @SafeVarargs
    private static Map<String, List<Map<String, String>>> pasted(Map<String, String>... cards) {
        return Map.of("cards", List.of(cards));
    }

    private static long deckId(String deckPath) {
        return Long.parseLong(deckPath.substring(deckPath.lastIndexOf('/') + 1));
    }

    private long rowsFor(String table, long cardId) {
        return jdbc.queryForObject("select count(*) from " + table + " where card_id = ?", Long.class, cardId);
    }

    private long sharedCard() {
        long set = jdbc.queryForObject("""
            insert into sets(set_key, title, description, publisher_name, subject, created_at, updated_at)
            values (?, 'Shared', '', 'Revue', 'History', now(), now()) returning id
            """, Long.class, UUID.randomUUID().toString());
        return jdbc.queryForObject("""
            insert into cards(set_id, content_key, position, question, answer, created_at, updated_at)
            values (?, ?, 0, 'Shared question', 'Answer', now(), now()) returning id
            """, Long.class, set, UUID.randomUUID().toString());
    }

    private static Map<String, String> card(String question, String answer) {
        return Map.of("question", question, "answer", answer);
    }

    private static JsonNode assertOneCardDeletionEvent(
        CapturedOutput output,
        String name,
        String from,
        String to,
        int cardCount) {
        var events = StructuredEvents.named(output, name);
        assertThat(events).singleElement().satisfies(event -> {
            assertThat(event.at("/entity/type").asString()).isEqualTo("card_deletion");
            assertThat(event.at("/state/from").asString()).isEqualTo(from);
            assertThat(event.at("/state/to").asString()).isEqualTo(to);
            assertThat(event.at("/card/count").asInt()).isEqualTo(cardCount);
        });
        return events.getFirst();
    }

    private static MockHttpServletRequestBuilder importBody(String deckPath, String json) {
        return post(deckPath + "/import").header("Idempotency-Key", UUID.randomUUID())
            .contentType("application/json")
            .content(json);
    }

    private void assertPrivateCardHidden(MvcResult result) throws Exception {
        assertThat(result.getResponse().getStatus()).isEqualTo(404);
        assertThat(result.getResponse().getContentAsString()).doesNotContain(PRIVATE_TEXT);
        assertThat(body(result).has("card")).isFalse();
    }

    private JsonNode body(MvcResult result) throws Exception {
        return json.readTree(result.getResponse().getContentAsString());
    }

    private static java.time.OffsetDateTime at(Instant time) {
        return time.atOffset(ZoneOffset.UTC);
    }

    private static Map<String, String> longCard(int bytes) {
        return Map.of("question", "Q", "answer", "A", "explanation", "e".repeat(bytes - 2));
    }

    /** Adds cards that hold exactly this many bytes of text, in cards of 2,000 bytes and one for the rest. */
    private void fillCardText(String deckPath, long bytes) {
        jdbc.update("""
            insert into cards(deck_id, position, question, answer, explanation, created_at, updated_at)
            select ?, number, 'Q', 'A', repeat('e', least(2000, ? - (number - 1) * 2000)::int - 2), now(), now()
            from generate_series(1, ceil(? / 2000.0)::bigint) number
            """, deckId(deckPath), bytes, bytes);
    }

    private long receiptsFor(String table, Browser learner) {
        return jdbc.queryForObject("select count(*) from " + table + " where owner_id = ?", Long.class, learner.id);
    }

    private long countedCards(Browser learner) {
        return store.storageUse(learner.id, now.get()).counted().cards();
    }

    private final class Browser {
        private final Map<String, Cookie> cookies = new java.util.concurrent.ConcurrentHashMap<>();
        private final UUID id;
        private final String username;

        Browser() throws Exception {
            send(get("/api/v1/auth/csrf"));
            username = UUID.randomUUID().toString().replace("-", "");
            assertThat(send(AccountFixtures.verifyInvite()).getResponse().getStatus()).isEqualTo(204);
            var result = send(
                post("/api/v1/auth/register").contentType("application/x-www-form-urlencoded")
                    .param("username", username)
                    .param("password", AccountFixtures.PASSWORD));
            assertThat(result.getResponse().getStatus()).isEqualTo(200);
            id = jdbc.queryForObject("select id from users where username = ?", UUID.class, username);
            send(get("/api/v1/auth/csrf"));
        }

        String createDeck(String title) throws Exception {
            var created = send(post("/api/v1/decks"), Map.of("title", title));
            assertThat(created.getResponse().getStatus()).isEqualTo(201);
            return "/api/v1/decks/" + body(created).get("id").asString();
        }

        long addRatedCard(String deckPath, String question) throws Exception {
            long cardId = body(send(post(deckPath + "/cards"), card(question, "Answer"))).get("id").asLong();
            send(get("/api/v1/cards/due"));
            assertThat(rate(cardId, 0).getResponse().getStatus()).isEqualTo(200);
            return cardId;
        }

        MvcResult edit(String cardPath, int displayedVersion, Map<String, String> text) throws Exception {
            return send(patch(cardPath).header("X-Content-Version", displayedVersion), text);
        }

        int deleteAs(UUID requestId, String path, Map<String, ?> selection) throws Exception {
            return send(post(path).header("Idempotency-Key", requestId), selection).getResponse().getStatus();
        }

        MvcResult rate(long cardId, int expectedVersion) throws Exception {
            return send(
                post("/api/v1/reviews/" + cardId),
                Map.of(
                    "rating",
                    "GOOD",
                    "attemptMode",
                    "ANSWERED",
                    "requestId",
                    UUID.randomUUID().toString(),
                    "expectedVersion",
                    expectedVersion,
                    "contentVersion",
                    1));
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
}
