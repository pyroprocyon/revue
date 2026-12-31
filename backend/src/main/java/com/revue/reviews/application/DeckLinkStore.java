package com.revue.reviews.application;

import com.revue.reviews.domain.ExamType;
import java.time.LocalDate;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Persistence port for the public links of one learner's own decks. */
public interface DeckLinkStore {
    /** The nearest upcoming test that covers the deck. */
    record NextTest(LocalDate date, ExamType type) {
    }

    /**
     * A deck's link as its owner sees it. {@code code} is absent until the link is first turned on. A link that the
     * maintainer took down is off, and its owner can't turn it on.
     */
    record Link(@Nullable String code, boolean on, boolean takenDown, boolean showsTest, @Nullable NextTest nextTest) {
    }

    /** Empty when the learner has no such deck, or it is in Recently deleted. */
    Optional<Link> link(UUID owner, long deckId, LocalDate today);

    /** Keeps the code of a link that was on before. {@code newCode} is used only the first time. */
    void save(UUID owner, long deckId, String newCode, Link before, boolean on, boolean showsTest);

    Optional<Long> ownDeck(UUID owner, String code);
}
