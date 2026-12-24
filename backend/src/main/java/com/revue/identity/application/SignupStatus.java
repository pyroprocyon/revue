package com.revue.identity.application;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Tells the signup page whether signup is paused. The answer can be as old as its lifetime, because a database read for
 * each person turned away would keep the hosted database awake. Every signup attempt replaces or drops it.
 */
public class SignupStatus {
    private final SignupLimitStore limits;
    private final Clock clock;
    private final Duration lifetime;
    private final AtomicReference<Answer> answer = new AtomicReference<>(Answer.none());

    public SignupStatus(SignupLimitStore limits, Clock clock, Duration lifetime) {
        this.limits = limits;
        this.clock = clock;
        this.lifetime = lifetime;
    }

    public boolean paused() {
        Answer known = answer.get();
        if (clock.instant().isBefore(known.usableUntil())) {
            return known.state() != SignupState.OPEN;
        }
        SignupState state = limits.state();
        remember(state, known);
        return state != SignupState.OPEN;
    }

    void requireOpen() {
        Answer before = answer.get();
        SignupState state = limits.state();
        if (!remember(state, before)) {
            forget();
        }
        state.requireOpen();
    }

    void forget() {
        answer.set(Answer.none());
    }

    /** Keeps nothing if the answer changed during the read, because the state just read may be the older one. */
    private boolean remember(SignupState state, Answer before) {
        return answer.compareAndSet(before, new Answer(state, clock.instant().plus(lifetime)));
    }

    private record Answer(SignupState state, Instant usableUntil) {
        static Answer none() {
            return new Answer(SignupState.OPEN, Instant.MIN);
        }
    }
}
