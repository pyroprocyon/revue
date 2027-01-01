package com.revue.reviews.application;

import com.revue.reviews.domain.ReportReason;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Persistence port for the maintainer's checks of shared decks. */
public interface DeckCheckStore {
    /** A deck that spreads is checked at this many saved copies, and again each time the number doubles. */
    int FIRST_COPIES_TO_CHECK = 100;

    /** What visitors of a deck's link get. */
    enum LinkState {
        ON,
        /** The sender turned it off, or deleted the deck. */
        OFF,
        /** Reports turned it off until a check. */
        PAUSED,
        KEPT_OFF
    }

    /**
     * A deck that needs a check.
     *
     * @param people how many reported something serious
     * @param mainReason what most of them chose
     * @param savedBy how many students saved a copy
     */
    record WaitingDeck(
        long id,
        String title,
        String sharer,
        LinkState link,
        long people,
        @Nullable ReportReason mainReason,
        long savedBy) {
    }

    List<WaitingDeck> waitingDecks(int limit);

    /** The first decks that these were copied from, when their link is on and nobody checked them as they are now. */
    List<WaitingDeck> originalsOf(List<Long> deckIds);

    /** Returns false when an email already went out that day. */
    boolean claimEmail(LocalDate day);

    /** Lets a later try send the day's email. */
    void releaseEmail(LocalDate day);

    void saveSecret(String secretHash, long deckId, Instant expiresAt);

    /** Forgets check links that ended by now, and the days of emails before the given one. */
    void forgetOld(Instant now, LocalDate oldestDay);

    Optional<Long> deckOf(String secretHash, Instant now);

    /** One card as visitors and copies show it. */
    record Card(String question, String answer, @Nullable String explanation, @Nullable String memoryHook) {
    }

    /** The first deck that a copy came from. */
    record Source(String title, String sharer) {
    }

    /**
     * A deck as the maintainer checks it.
     *
     * @param version names these exact cards and this name, so a button can't decide about others
     * @param leftOn whether these same cards were checked and left on, and nothing asks for another check since
     * @param changedAfterReports whether someone reported other cards than these
     * @param endsSharing whether keeping this deck off stops its sender from turning on links
     * @param source the first deck it was copied from, when that link is on
     */
    record CheckedDeck(
        String title,
        String sharer,
        LinkState link,
        boolean leftOn,
        long savedBy,
        Map<ReportReason, Long> reports,
        boolean changedAfterReports,
        boolean endsSharing,
        @Nullable Source source,
        String version,
        List<Card> cards) {
    }

    Optional<CheckedDeck> deck(long deckId, int keptOffDecksThatEndSharing);

    /** Waits for reports of this deck, and returns its current version. */
    Optional<String> lockVersion(long deckId);

    /** Keeps the deck's link and the links of its copies off. Returns the students whose links changed. */
    Set<UUID> keepOff(long deckId, Instant now);

    /** Undoes an earlier decision and remembers the checked version. Returns the students whose links changed. */
    Set<UUID> leaveOn(long deckId, String version);
}
