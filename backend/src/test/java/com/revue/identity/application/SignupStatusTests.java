package com.revue.identity.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.revue.identity.EmailTestConfiguration.AdjustableClock;
import java.time.Duration;
import org.junit.jupiter.api.Test;

class SignupStatusTests {
    private static final Duration LIFETIME = Duration.ofHours(1);

    private final AdjustableClock clock = new AdjustableClock();
    private final CountedLimits limits = new CountedLimits();
    private final SignupStatus status = new SignupStatus(limits, clock, LIFETIME);

    @Test
    void visitorsShareOneReadUntilItsLifetimeEnds() {
        limits.state = SignupState.FULL;
        assertThat(status.paused()).isTrue();
        limits.state = SignupState.OPEN;
        clock.advance(LIFETIME.minusSeconds(1));
        assertThat(status.paused()).isTrue();
        assertThat(limits.reads).isOne();

        clock.advance(Duration.ofSeconds(1));
        assertThat(status.paused()).isFalse();
        assertThat(limits.reads).isEqualTo(2);
    }

    @Test
    void refusedSignupTurnsThePageToPausedForTheNextVisitor() {
        assertThat(status.paused()).isFalse();
        limits.state = SignupState.PAUSED;

        assertThatThrownBy(status::requireOpen).isInstanceOf(AccountProblem.class);

        assertThat(status.paused()).isTrue();
        assertThat(limits.reads).isEqualTo(2);
    }

    @Test
    void readThatTheLastSignupOvertakesIsNotKept() {
        limits.duringRead = () -> {
            limits.state = SignupState.FULL;
            status.forget();
        };
        assertThat(status.paused()).isFalse();
        limits.duringRead = () -> {
        };

        assertThat(status.paused()).isTrue();
    }

    @Test
    void refusedSignupIsNotHiddenByAnOlderAnswerStoredDuringItsRead() {
        limits.duringRead = () -> {
            limits.duringRead = () -> {
            };
            limits.state = SignupState.OPEN;
            status.paused();
            limits.state = SignupState.PAUSED;
        };
        limits.state = SignupState.PAUSED;
        assertThatThrownBy(status::requireOpen).isInstanceOf(AccountProblem.class);

        assertThat(status.paused()).isTrue();
    }

    private static final class CountedLimits implements SignupLimitStore {
        private SignupState state = SignupState.OPEN;
        private Runnable duringRead = () -> {
        };
        private int reads;

        @Override
        public SignupState state() {
            reads++;
            SignupState seen = state;
            duringRead.run();
            return seen;
        }

        @Override
        public SignupState lockedState() {
            throw new UnsupportedOperationException();
        }
    }
}
