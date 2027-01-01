package com.revue.reviews.application;

import com.revue.reviews.application.DeckCheckStore.CheckedDeck;
import java.time.Clock;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** Shows the maintainer one shared deck and saves the decision. The secret from the email is the only permission. */
@Service
public class DeckCheckService {
    private final DeckCheckStore store;
    private final SharedDeckVisitors visitors;
    private final Clock clock;

    public DeckCheckService(DeckCheckStore store, SharedDeckVisitors visitors, Clock clock) {
        this.store = store;
        this.visitors = visitors;
        this.clock = clock;
    }

    /** What the maintainer chose about the version on screen. All are required. */
    public record Decision(@Nullable String secret, @Nullable String version, @Nullable Boolean on) {
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public CheckedDeck deck(@Nullable String secret) {
        return read(deckOf(secret));
    }

    @Transactional
    public CheckedDeck decide(Decision decision) {
        long deckId = deckOf(decision.secret());
        if (decision.version() == null || decision.on() == null) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION);
        }
        String current = store.lockVersion(deckId).orElseThrow(DeckCheckService::notFound);
        if (!current.equals(decision.version())) {
            throw new DeckProblem(DeckProblem.Kind.STALE_DECK);
        }
        Set<UUID> changed = Boolean.TRUE.equals(decision.on())
            ? store.leaveOn(deckId, current)
            : store.keepOff(deckId, clock.instant());
        changed.forEach(visitors::showChanges);
        return read(deckId);
    }

    private CheckedDeck read(long deckId) {
        return store.deck(deckId, DeckLinkService.KEPT_OFF_DECKS_THAT_END_SHARING)
            .orElseThrow(DeckCheckService::notFound);
    }

    private long deckOf(@Nullable String secret) {
        if (secret == null) {
            throw notFound();
        }
        return store.deckOf(CheckSecret.hash(secret), clock.instant()).orElseThrow(DeckCheckService::notFound);
    }

    private static DeckProblem notFound() {
        return new DeckProblem(DeckProblem.Kind.NOT_FOUND);
    }
}
