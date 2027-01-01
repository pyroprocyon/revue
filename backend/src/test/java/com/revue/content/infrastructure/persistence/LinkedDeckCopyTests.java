package com.revue.content.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.content.application.LinkedDeck;
import com.revue.content.application.LinkedDeckQueries;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Visits read the database at most once per lifetime, yet a sharer's change shows to the very next visitor. */
class LinkedDeckCopyTests {
    private static final UUID ANA = new UUID(0, 1);
    private static final UUID BEN = new UUID(0, 2);
    private static final Duration LIFETIME = Duration.ofHours(1);

    private final AdjustableClock clock = new AdjustableClock();
    private final FakeDatabase database = new FakeDatabase();
    private final Deque<Runnable> background = new ArrayDeque<>();
    private final LinkedDeckCopy copy = new LinkedDeckCopy(database, clock, LIFETIME, background::add);

    @Test
    void visitsAndUnknownCodesReadTheDatabaseOnce() {
        database.save(deck("anasdeck", ANA, "Biology"));

        assertThat(titleOf("anasdeck")).contains("Biology");
        assertThat(titleOf("nosuch22")).isEmpty();
        clock.advance(LIFETIME.minusSeconds(1));
        assertThat(titleOf("anasdeck")).contains("Biology");

        assertThat(database.reads).isEqualTo(1);
    }

    @Test
    void anOwnersChangeShowsAtOnceAndLeavesOtherDecksAlone() {
        database.save(deck("anasdeck", ANA, "Biology"));
        database.save(deck("bensdeck", BEN, "History"));
        titleOf("anasdeck");

        database.save(deck("anasdeck", ANA, "Cell biology"));
        database.save(deck("newdeck2", ANA, "Genetics"));
        copy.showChangesOf(ANA);

        assertThat(titleOf("anasdeck")).contains("Cell biology");
        assertThat(titleOf("newdeck2")).contains("Genetics");
        assertThat(titleOf("bensdeck")).contains("History");

        database.turnOff("anasdeck");
        copy.showChangesOf(ANA);

        assertThat(titleOf("anasdeck")).isEmpty();
        assertThat(titleOf("newdeck2")).contains("Genetics");
        assertThat(database.reads).isEqualTo(1);
    }

    @Test
    void refreshThatReadTheOldLinksDoesNotBringBackOneTurnedOffMeanwhile() {
        database.save(deck("anasdeck", ANA, "Biology"));
        titleOf("anasdeck");
        clock.advance(LIFETIME);
        assertThat(titleOf("anasdeck")).contains("Biology");
        database.afterNextRead = () -> {
            database.turnOff("anasdeck");
            copy.showChangesOf(ANA);
        };

        background.remove().run();

        assertThat(database.reads).isEqualTo(2);
        assertThat(titleOf("anasdeck")).isEmpty();
    }

    @Test
    void anOlderReadThatFinishesLastDoesNotReplaceTheNewerOne() {
        database.save(deck("anasdeck", ANA, "Biology"));
        titleOf("anasdeck");
        database.afterNextOwnerRead = () -> {
            database.turnOff("anasdeck");
            copy.showChangesOf(ANA);
        };

        copy.showChangesOf(ANA);

        assertThat(titleOf("anasdeck")).isEmpty();
    }

    @Test
    void changeThatCannotBeReadDropsTheCopySoTheNextVisitReadsTheDatabase() {
        database.save(deck("anasdeck", ANA, "Biology"));
        titleOf("anasdeck");
        database.turnOff("anasdeck");
        database.failsForOwners = true;

        copy.showChangesOf(ANA);

        assertThat(titleOf("anasdeck")).isEmpty();
        assertThat(database.reads).isEqualTo(2);
    }

    @Test
    void olderReadCannotUndoTheChangeWhoseOwnReadFailed() {
        database.save(deck("anasdeck", ANA, "Biology"));
        titleOf("anasdeck");
        database.afterNextOwnerRead = () -> {
            database.turnOff("anasdeck");
            database.failsForOwners = true;
            copy.showChangesOf(ANA);
            assertThat(titleOf("anasdeck")).isEmpty();
        };

        copy.showChangesOf(ANA);

        assertThat(titleOf("anasdeck")).isEmpty();
    }

    @Test
    void changeWhoseCommitLostItsAnswerStillShows() {
        database.save(deck("anasdeck", ANA, "Biology"));
        titleOf("anasdeck");
        TransactionSynchronizationManager.initSynchronization();
        try {
            copy.ownerChanged(ANA);
            database.turnOff("anasdeck");
            TransactionSynchronizationManager.getSynchronizations()
                .forEach(change -> change.afterCompletion(TransactionSynchronization.STATUS_UNKNOWN));
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }

        assertThat(titleOf("anasdeck")).isEmpty();
    }

    @Test
    void deckBeyondTheLimitIsReadFromTheDatabase() {
        for (int number = 0; number <= LinkedDeckCopy.MAX_DECKS; number++) {
            database.save(deck("deck%04d".formatted(number), new UUID(1, number), "Deck " + number));
        }
        int newest = LinkedDeckCopy.MAX_DECKS;

        assertThat(titleOf("deck%04d".formatted(newest))).contains("Deck " + newest);
        assertThat(titleOf("deck0000")).contains("Deck 0");
        assertThat(database.singleReads).isEqualTo(1);
    }

    private Optional<String> titleOf(String code) {
        return copy.deck(code).map(LinkedDeck::title);
    }

    private static LinkedDeck deck(String code, UUID owner, String title) {
        return new LinkedDeck(code, owner, title, "sharer", 0, List.of(), List.of());
    }

    private static final class FakeDatabase implements LinkedDeckQueries {
        private final Map<String, LinkedDeck> decks = new LinkedHashMap<>();
        private int reads;
        private int singleReads;
        private boolean failsForOwners;
        private Runnable afterNextRead = () -> {
        };
        private Runnable afterNextOwnerRead = () -> {
        };

        void save(LinkedDeck deck) {
            decks.put(deck.code(), deck);
        }

        void turnOff(String code) {
            decks.remove(code);
        }

        @Override
        public Map<String, UUID> ownersByCode() {
            reads++;
            return decks.values().stream().collect(Collectors.toMap(LinkedDeck::code, LinkedDeck::owner));
        }

        @Override
        public List<LinkedDeck> latest(int limit) {
            var found = decks.values().stream().skip(Math.max(0, decks.size() - limit)).toList();
            Runnable change = afterNextRead;
            afterNextRead = () -> {
            };
            change.run();
            return found;
        }

        @Override
        public List<LinkedDeck> ofOwner(UUID owner) {
            if (failsForOwners) {
                throw new DataAccessResourceFailureException("Database asleep");
            }
            var found = decks.values().stream().filter(deck -> deck.owner().equals(owner)).toList();
            Runnable change = afterNextOwnerRead;
            afterNextOwnerRead = () -> {
            };
            change.run();
            return found;
        }

        @Override
        public Optional<LinkedDeck> byCode(String code) {
            singleReads++;
            return Optional.ofNullable(decks.get(code));
        }

        @Override
        public Map<String, UUID> codesBeingChecked() {
            return Map.of();
        }

        @Override
        public Set<String> codesBeingChecked(UUID owner) {
            return Set.of();
        }
    }

    private static final class AdjustableClock extends Clock {
        private Instant now = Instant.parse("2026-12-30T05:00:00Z");

        void advance(Duration duration) {
            now = now.plus(duration);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
