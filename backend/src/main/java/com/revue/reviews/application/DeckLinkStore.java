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

    /** Why an owner can't turn a link on. */
    enum Block {
        /** Reports turned it off until the maintainer checks it. */
        BEING_CHECKED,
        KEPT_OFF,
        /** The maintainer kept off the deck that this one was copied from. */
        ORIGINAL_KEPT_OFF,
        /** The maintainer kept off too many of this owner's decks. */
        SHARING_ENDED
    }

    /**
     * A deck's link as its owner sees it.
     *
     * @param code absent until the link is first turned on
     * @param blockedWord the word in the deck's name that keeps it off a public link
     * @param wrongAnswerReports how many people reported wrong answers in the cards as they are now
     */
    record Link(
        @Nullable String code,
        boolean on,
        @Nullable Block blocked,
        @Nullable String blockedWord,
        boolean showsTest,
        @Nullable NextTest nextTest,
        long wrongAnswerReports) {
    }

    /** What the owner chose, which stays saved while Revue keeps the link off. */
    record Switches(boolean on, boolean showsTest) {
    }

    /** Empty when the learner has no such deck, or it is in Recently deleted. */
    Optional<Link> link(UUID owner, long deckId, LocalDate today, int keptOffDecksThatEndSharing);

    /** Also true while the link waits for a check, because it can come back on by itself. */
    boolean isTurnedOn(UUID owner, long deckId);

    /** Keeps the code of a link that was on before. {@code newCode} is used only the first time. */
    void save(UUID owner, long deckId, String newCode, Switches before, Switches after);

    /** The learner's own deck behind a link, or the copy they saved of someone else's. */
    record Visit(@Nullable Long ownDeck, @Nullable Long copy) {
    }

    /** A learner's own link and their saved copy are found even while the link is off. */
    Visit visit(UUID learner, String code);

    /** What a copy of someone's shared deck adds to an account. */
    record SharedDeck(long id, DeckStore.Storage storage) {
    }

    /**
     * Empty while the link is off, whatever its visitors still see from memory. A decision about the deck waits until
     * the copy is saved, so keeping the deck off never misses that copy.
     */
    Optional<SharedDeck> sharedDeck(String code);

    /** Copies the deck as it is now, without its sources, ratings or schedules. Empty when the link was turned off. */
    Optional<DeckStore.Deck> saveCopy(UUID learner, long sharedDeck);
}
