package com.revue.identity.domain;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.identity.domain.CodeUsage.Limit;
import com.revue.identity.domain.CodeUsage.Refusal;
import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class ResetCodeUsageTests {
    private static final Instant NOW = Instant.parse("2026-12-22T21:30:00Z");
    private static final Duration UNTIL_MIDNIGHT_UTC = Duration.ofMinutes(150);

    @Test
    void lastCodeWithinEveryLimitIsAllowed() {
        assertThat(new ResetCodeUsage(79, 1, NOW.minusSeconds(60)).refusalAt(NOW)).isEmpty();
        assertThat(new ResetCodeUsage(0, 0, null).refusalAt(NOW)).isEmpty();
    }

    @ParameterizedTest
    @CsvSource({"80, 0, WHOLE_APP", "2, 2, LEARNER", "80, 2, WHOLE_APP"})
    void eachDailyLimitWaitsForTheNextUtcDay(int all, int account, Limit limit) {
        assertThat(new ResetCodeUsage(all, account, NOW.minusSeconds(1)).refusalAt(NOW))
            .contains(new Refusal(limit, UNTIL_MIDNIGHT_UTC));
    }

    @Test
    void sameAccountWaitsOneMinuteBetweenCodes() {
        assertThat(new ResetCodeUsage(1, 1, NOW.minusSeconds(59)).refusalAt(NOW))
            .contains(new Refusal(Limit.LEARNER, Duration.ofSeconds(1)));
    }
}
