package com.revue.identity.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.revue.identity.AccountFixtures;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

class SignupInvitesTests {
    private static final Instant NOW = Instant.parse("2026-12-01T00:00:00Z");
    private static final String CODE = AccountFixtures.PILOT_INVITE_CODE;

    @Test
    void grantsExpireAndFailAgainstMissingOrRotatedConfiguration() {
        var clock = Clock.fixed(NOW, ZoneOffset.UTC);
        var verifier = new SignupInvites(clock, CODE);
        var grant = verifier.verify("  " + CODE + "\n");
        assertThat(verifier.accepts(grant)).isTrue();
        var rotated = new SignupInvites(clock, "replacement-synthetic-code");
        assertThat(rotated.accepts(grant)).isFalse();
        var closed = new SignupInvites(clock, " ");
        assertThat(closed.accepts(grant)).isFalse();
        assertThatExceptionOfType(AccountProblem.class).isThrownBy(() -> closed.verify(CODE))
            .extracting(AccountProblem::kind)
            .isEqualTo(AccountProblem.Kind.SIGNUP_CLOSED);

        var expiring = new SignupInvites(Clock.offset(clock, Duration.ofMinutes(15).minusNanos(1)), CODE);
        var expired = new SignupInvites(Clock.offset(clock, Duration.ofMinutes(15)), CODE);
        assertThat(expiring.accepts(grant)).isTrue();
        assertThat(expired.accepts(grant)).isFalse();
    }

    @Test
    void physicalGuessBudgetRejectsFurtherAttemptsUntilTheWindowRenews() {
        var clock = mock(Clock.class);
        when(clock.instant()).thenReturn(NOW);
        var verifier = new SignupInvites(clock, CODE);
        for (int i = 0; i < 120; i++) {
            assertThatExceptionOfType(AccountProblem.class).isThrownBy(() -> verifier.verify("incorrect"))
                .extracting(AccountProblem::kind)
                .isEqualTo(AccountProblem.Kind.INVITE_INVALID);
        }
        assertThatExceptionOfType(AccountProblem.class).isThrownBy(() -> verifier.verify(CODE))
            .extracting(AccountProblem::kind)
            .isEqualTo(AccountProblem.Kind.OVERLOADED);
        when(clock.instant()).thenReturn(NOW.plusSeconds(60));
        assertThat(verifier.accepts(verifier.verify(CODE))).isTrue();
    }
}
