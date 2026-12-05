package com.revue.identity.application;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import org.jspecify.annotations.Nullable;

/** Verifies the pilot code and its grants without consulting account or session storage. */
public class SignupInvites {
    private static final Duration GRANT_DURATION = Duration.ofMinutes(15);
    private static final Duration ATTEMPT_WINDOW = Duration.ofMinutes(1);
    private static final int ATTEMPTS_PER_WINDOW = 120;
    private static final int MAX_CODE_LENGTH = 128;

    private final Clock clock;
    private final byte @Nullable [] codeDigest;
    private final @Nullable String grantRevision;
    private Instant windowEnds = Instant.MIN;
    private int attempts;

    public SignupInvites(Clock clock, String configuredCode) {
        this.clock = clock;
        String code = configuredCode.strip();
        boolean enabled = !code.isEmpty() && code.length() <= MAX_CODE_LENGTH;
        codeDigest = enabled ? digest("invite:" + code) : null;
        grantRevision = enabled ? HexFormat.of().formatHex(digest("signup-grant:" + code)) : null;
    }

    boolean configured() {
        return grantRevision != null;
    }

    /** Bounds all comparisons in this process, independently of the database-backed login and signup limits. */
    Grant verify(String submittedCode) {
        if (codeDigest == null || grantRevision == null) {
            throw new AccountProblem(AccountProblem.Kind.SIGNUP_CLOSED, "Account creation is closed right now.");
        }
        Instant now = clock.instant();
        admitAttempt(now);
        String code = submittedCode.strip();
        if (code.length() > MAX_CODE_LENGTH || !MessageDigest.isEqual(codeDigest, digest("invite:" + code))) {
            throw new AccountProblem(
                AccountProblem.Kind.INVITE_INVALID,
                "That invite code didn’t match. Check it and try again.");
        }
        return new Grant(now.plus(GRANT_DURATION), grantRevision);
    }

    boolean accepts(Grant grant) {
        return grantRevision != null
            && clock.instant().isBefore(grant.expiresAt())
            && grantRevision.equals(grant.revision());
    }

    private synchronized void admitAttempt(Instant now) {
        if (!now.isBefore(windowEnds)) {
            windowEnds = now.plus(ATTEMPT_WINDOW);
            attempts = 0;
        }
        if (attempts >= ATTEMPTS_PER_WINDOW) {
            throw new AccountProblem(AccountProblem.Kind.OVERLOADED, "Please wait a moment and try again");
        }
        attempts++;
    }

    private static byte[] digest(String value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    /** The expiry and configured code revision for a verified browser session. */
    public record Grant(Instant expiresAt, String revision) {
        @Override
        public String toString() {
            return "Grant[redacted]";
        }
    }
}
