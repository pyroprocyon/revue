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

    /** The learner's own deck behind a link, or the copy they saved of someone else's. */
    record Visit(@Nullable Long ownDeck, @Nullable Long copy) {
    }

    /** A learner's own link and their saved copy are found even while the link is off. */
    Visit visit(UUID learner, String code);

    /** What a copy of someone's shared deck adds to an account. */
    record SharedDeck(long id, DeckStore.Storage storage) {
    }

    /** Empty while the link is off, whatever its visitors still see from memory. */
    Optional<SharedDeck> sharedDeck(String code);

    /** Copies the deck as it is now, without its sources, ratings or schedules. Empty when the link was turned off. */
    Optional<DeckStore.Deck> saveCopy(UUID learner, long sharedDeck);
}
