package com.revue.identity.infrastructure.turnstile;

import com.revue.identity.application.AccountProblem;
import com.revue.identity.application.SignupCheck;
import com.revue.identity.infrastructure.turnstile.TurnstileClient.Accepted;
import com.revue.identity.infrastructure.turnstile.TurnstileClient.Answer;
import com.revue.identity.infrastructure.turnstile.TurnstileClient.NoAnswer;
import com.revue.identity.infrastructure.turnstile.TurnstileClient.Refused;
import com.revue.identity.infrastructure.turnstile.TurnstileClient.UsedOrExpired;
import com.revue.identity.infrastructure.turnstile.TurnstileClient.WrongSettings;
import java.util.Optional;
import java.util.concurrent.Semaphore;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.event.Level;

/** Lets a signup continue only with a token that Cloudflare Turnstile accepts. */
final class TurnstileCheck implements SignupCheck, AutoCloseable {
    private static final Logger LOG = LoggerFactory.getLogger(TurnstileCheck.class);
    private static final int LONGEST_TOKEN = 2048;
    /** Production has 20 request threads, so a slow Cloudflare can't take them all. */
    private static final int CHECKS_AT_ONCE = 5;

    private final Semaphore checks = new Semaphore(CHECKS_AT_ONCE);
    private final String siteKey;
    private final TurnstileClient client;

    TurnstileCheck(String siteKey, TurnstileClient client) {
        this.siteKey = siteKey;
        this.client = client;
    }

    @Override
    public Optional<String> pageKey() {
        return Optional.of(siteKey);
    }

    @Override
    public void confirm(@Nullable String token) {
        if (token == null || token.isBlank()) {
            throw refused("no_token");
        }
        if (token.length() > LONGEST_TOKEN) {
            throw refused("token_too_long");
        }
        switch (verify(token)) {
            case Accepted() -> {
                // The command's own line reports the new account.
            }
            case Refused(String code) -> throw refused(code);
            case UsedOrExpired() -> throw usedOrExpired();
            case WrongSettings(String code) -> {
                log(Level.ERROR, "failure", code, "Cloudflare refused Revue's Turnstile settings");
                throw unavailable();
            }
            case NoAnswer(String reason, _) -> {
                log(Level.WARN, "unknown", reason, "Cloudflare Turnstile gave no usable answer");
                throw unavailable();
            }
        }
    }

    private Answer verify(String token) {
        if (!checks.tryAcquire()) {
            throw new AccountProblem(AccountProblem.Kind.AUTHENTICATION_BUSY, "Please wait a moment and try again");
        }
        try {
            return client.verify(token);
        } finally {
            checks.release();
        }
    }

    private static AccountProblem refused(String code) {
        log(Level.INFO, "rejected", code, "Signup check refused");
        return new AccountProblem(
            AccountProblem.Kind.SIGNUP_CHECK_REFUSED,
            "The security check didn’t pass. Reload the page and try again.");
    }

    private static AccountProblem usedOrExpired() {
        log(Level.INFO, "rejected", "timeout-or-duplicate", "Signup check refused");
        return new AccountProblem(
            AccountProblem.Kind.SIGNUP_CHECK_EXPIRED,
            "The security check ended. Reload the page and try again.");
    }

    private static AccountProblem unavailable() {
        return new AccountProblem(
            AccountProblem.Kind.SIGNUP_CHECK_UNAVAILABLE,
            "We can’t check new accounts right now, so yours wasn’t created. Try again in a minute.");
    }

    private static void log(Level level, String outcome, String reason, String message) {
        LOG.atLevel(level)
            .addKeyValue("event.name", "auth.signup_check")
            .addKeyValue("event.outcome", outcome)
            .addKeyValue("event.reason", reason)
            .log(message);
    }

    @Override
    public void close() {
        client.close();
    }
}
