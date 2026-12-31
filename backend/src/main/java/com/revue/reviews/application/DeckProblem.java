package com.revue.reviews.application;

import java.io.Serializable;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Expected personal-deck failures that are safe to show to the signed-in learner. */
public class DeckProblem extends RuntimeException {
    private final Kind kind;
    private final @Nullable LimitRefusal limitRefusal;
    private final long retryAfterSeconds;

    /** Distinguishes rejected input, a deck or card the learner cannot use, and account limits. */
    public enum Kind {
        INVALID_TEXT,
        INVALID_PAGE,
        INVALID_SELECTION,
        INVALID_PRACTICE,
        NOT_FOUND,
        DECK_LIMIT,
        STALE_DECK,
        STALE_CARD,
        CREATE_CONFLICT,
        UNDO_EXPIRED,
        DELETION_UNAVAILABLE,
        CARD_LIMIT,
        TEXT_LIMIT,
        LINK_TAKEN_DOWN
    }

    /** The account limit that refused a change, and the amounts that led to it. */
    public record LimitRefusal(String limit, String action, UUID learner, long used, long requested, long allowed)
        implements
            Serializable {
        public long available() {
            return Math.max(0, allowed - used);
        }
    }

    public DeckProblem(Kind kind) {
        this(kind, null);
    }

    /** Keeps the validation failure that explains why the text was rejected. */
    public DeckProblem(Kind kind, @Nullable Throwable cause) {
        this(kind, cause, null, 0);
    }

    private DeckProblem(
        Kind kind,
        @Nullable Throwable cause,
        @Nullable LimitRefusal limitRefusal,
        long retryAfterSeconds) {
        super(kind.name(), cause);
        this.kind = kind;
        this.limitRefusal = limitRefusal;
        this.retryAfterSeconds = retryAfterSeconds;
    }

    public static DeckProblem limitReached(Kind kind, LimitRefusal refusal, long retryAfterSeconds) {
        return new DeckProblem(kind, null, refusal, retryAfterSeconds);
    }

    public long retryAfterSeconds() {
        return retryAfterSeconds;
    }

    public Kind kind() {
        return kind;
    }

    public @Nullable LimitRefusal limitRefusal() {
        return limitRefusal;
    }
}
