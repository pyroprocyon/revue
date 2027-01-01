package com.revue.reviews.application;

import com.revue.reviews.domain.ReportReason;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Persistence port for reports of shared decks. */
public interface DeckReportStore {
    /** A student by account, or a guest by a scrambled network address. */
    record Reporter(@Nullable UUID account, @Nullable String network) {
        static Reporter student(UUID account) {
            return new Reporter(account, null);
        }

        static Reporter guest(String network) {
            return new Reporter(null, network);
        }
    }

    /**
     * A deck whose owner has its link on.
     *
     * @param decided whether the maintainer keeps the link off, or checked these same cards and left it on
     */
    record ReportedDeck(long id, UUID owner, boolean decided) {
    }

    /** Lets one report of a deck in at a time, so two people who report together are both counted. */
    Optional<ReportedDeck> lockDeck(String code);

    Optional<ReportReason> earlierReport(long deckId, Reporter reporter);

    /** Replaces the reporter's earlier report. One that says the same about the same cards changes nothing. */
    void save(long deckId, Reporter reporter, ReportReason reason, Instant now);

    /** Counts the people whose report can turn the link off. */
    long seriousReports(long deckId);

    /** Returns whether the link was still on for visitors. */
    boolean pauseLink(long deckId, Instant now);

    void markWrongAnswersSeen(UUID owner, long deckId);

    void eraseBefore(Instant cutoff);
}
