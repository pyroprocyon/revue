package com.revue.identity.application;

import java.time.Duration;
import java.util.Optional;
import org.jspecify.annotations.Nullable;

/** Carries a safe account failure and its HTTP-independent category. */
public class AccountProblem extends RuntimeException {
    private final Kind kind;
    private final @Nullable Duration retryAfter;

    public AccountProblem(Kind kind, String message) {
        this(kind, message, null);
    }

    public AccountProblem(Kind kind, String message, @Nullable Duration retryAfter) {
        super(message);
        this.kind = kind;
        this.retryAfter = retryAfter;
    }

    public Kind kind() {
        return kind;
    }

    /** The wait before another try can succeed, when it depends on when earlier ones were made. */
    public Optional<Duration> retryAfter() {
        return Optional.ofNullable(retryAfter);
    }

    /** Failure categories with distinct credential, availability and overload handling. */
    public enum Kind {
        INVALID_CREDENTIALS,
        UNAVAILABLE_USERNAME,
        WRONG_PASSWORD,
        PASSWORD_REQUIRED,
        PASSWORD_NOT_ACCEPTED,
        DELETION_PENDING,
        DELETION_RECOVERY_REQUIRED,
        DELETION_DEADLINE_PASSED,
        EMAIL_UNAVAILABLE,
        EMAIL_IN_USE,
        EMAIL_LIMIT_REACHED,
        TOO_MANY_CODES,
        CODE_NOT_ACCEPTED,
        CODE_ENDED,
        INVITE_INVALID,
        INVITE_REQUIRED,
        SIGNUP_CLOSED,
        SIGNUP_PAUSED,
        SIGNUP_FULL,
        SIGNUP_CHECK_REFUSED,
        SIGNUP_CHECK_EXPIRED,
        SIGNUP_CHECK_UNAVAILABLE,
        AUTHENTICATION_BUSY,
        OVERLOADED
    }
}
