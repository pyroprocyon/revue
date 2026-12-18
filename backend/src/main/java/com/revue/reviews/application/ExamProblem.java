package com.revue.reviews.application;

import org.jspecify.annotations.Nullable;

/** Expected exam failures that are safe to show to the signed-in learner. */
public class ExamProblem extends RuntimeException {
    private final Kind kind;

    /** Distinguishes input the learner can correct from decks and limits that changed elsewhere. */
    public enum Kind {
        INVALID_EXAM,
        INVALID_DATE,
        DECK_UNAVAILABLE,
        EXAM_LIMIT
    }

    public ExamProblem(Kind kind) {
        this(kind, null);
    }

    public ExamProblem(Kind kind, @Nullable Throwable cause) {
        super(kind.name(), cause);
        this.kind = kind;
    }

    public Kind kind() {
        return kind;
    }
}
