package com.revue.content.infrastructure.persistence;

import com.revue.content.application.LinkedDeck;
import com.revue.content.application.LinkedDeckQueries;
import com.revue.content.application.LinkedDecks;
import java.time.Clock;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Keeps the decks whose link is on in memory, so scattered visits from a class chat don't wake a paused database. It
 * holds every code, so an unknown one is answered from memory too. Only {@code MAX_DECKS} whole decks are kept, and a
 * visit to any other reads the database.
 */
@Component
class LinkedDeckCopy implements LinkedDecks {
    static final int MAX_DECKS = 500;
    private static final Logger LOG = LoggerFactory.getLogger(LinkedDeckCopy.class);
    private final LinkedDeckQueries queries;
    private final RefreshedCopy<Links> copy;
    private final AtomicLong reads = new AtomicLong();
    private final Map<UUID, Long> shownReads = new HashMap<>();

    @Autowired
    LinkedDeckCopy(
        LinkedDeckQueries queries,
        Clock clock,
        @Value("${revue.public-reviewers.copy-lifetime}") Duration lifetime) {
        this(queries, clock, lifetime, task -> Thread.ofVirtual().name("shared-deck-copy-refresh").start(task));
    }

    LinkedDeckCopy(LinkedDeckQueries queries, Clock clock, Duration lifetime, Executor background) {
        this.queries = queries;
        copy = new RefreshedCopy<>(
            () -> Links.of(queries.ownersByCode(), queries.latest(MAX_DECKS), queries.codesBeingChecked()),
            links -> links.owners().size(),
            new RefreshedCopy.LogNames(
                "shared_deck.copy_refresh",
                "Shared deck copy",
                "shared_deck.links",
                "shared_deck.old_copy_served"),
            clock,
            lifetime,
            background);
    }

    @Override
    public Optional<LinkedDeck> deck(String code) {
        Links links = copy.current();
        if (!links.owners().containsKey(code)) {
            return Optional.empty();
        }
        LinkedDeck kept = links.decks().get(code);
        return kept == null ? queries.byCode(code) : Optional.of(kept);
    }

    @Override
    public boolean isBeingChecked(String code) {
        return copy.current().beingChecked().containsKey(code);
    }

    /** Runs however the transaction ends, because a commit that reports a failure may still have been saved. */
    @Override
    public void ownerChanged(UUID owner) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                showChangesOf(owner);
            }
        });
    }

    /** A failed read must not leave a link that was just turned off on show, so it drops the whole copy instead. */
    void showChangesOf(UUID owner) {
        long read = reads.incrementAndGet();
        try {
            show(owner, queries.ofOwner(owner), queries.codesBeingChecked(owner), read);
        } catch (RuntimeException failure) {
            dropCopy(owner, read);
            LOG.atWarn()
                .addKeyValue("event.name", "shared_deck.copy_change")
                .addKeyValue("event.outcome", "failure")
                .addKeyValue("event.reason", failure.getClass().getSimpleName())
                .addKeyValue("actor.id", owner)
                .log("Could not read a sharer's change, so the shared deck copy was dropped");
        }
    }

    /** Reads can finish out of order. The one that started last saw every change saved before it. */
    private synchronized void show(UUID owner, List<LinkedDeck> decks, Set<String> beingChecked, long read) {
        if (shownReads.getOrDefault(owner, 0L) > read) {
            return;
        }
        shownReads.put(owner, read);
        copy.change(links -> links.withDecksOf(owner, decks, beingChecked));
    }

    private synchronized void dropCopy(UUID owner, long failedRead) {
        shownReads.merge(owner, failedRead, Math::max);
        copy.forget();
    }

    private record Links(Map<String, UUID> owners, Map<String, LinkedDeck> decks, Map<String, UUID> beingChecked) {

        static Links of(Map<String, UUID> owners, List<LinkedDeck> latest, Map<String, UUID> beingChecked) {
            return new Links(
                Map.copyOf(owners),
                latest.stream().collect(Collectors.toUnmodifiableMap(LinkedDeck::code, Function.identity())),
                Map.copyOf(beingChecked));
        }

        Links withDecksOf(UUID owner, List<LinkedDeck> current, Set<String> nowChecked) {
            Map<String, UUID> newOwners = new HashMap<>(owners);
            Map<String, LinkedDeck> newDecks = new HashMap<>(decks);
            newOwners.values().removeIf(owner::equals);
            newDecks.values().removeIf(deck -> deck.owner().equals(owner));
            for (LinkedDeck deck : current) {
                newOwners.put(deck.code(), owner);
                if (newDecks.size() < MAX_DECKS) {
                    newDecks.put(deck.code(), deck);
                }
            }
            Map<String, UUID> newChecked = new HashMap<>(beingChecked);
            newChecked.values().removeIf(owner::equals);
            nowChecked.forEach(code -> newChecked.put(code, owner));
            return new Links(Map.copyOf(newOwners), Map.copyOf(newDecks), Map.copyOf(newChecked));
        }
    }
}
