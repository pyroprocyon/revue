package com.revue.identity.domain;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.identity.domain.CodeUsage.Limit;
import com.revue.identity.domain.CodeUsage.Refusal;
import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class CodeUsageTests {
    private static final Instant NOW = Instant.parse("2026-12-22T21:30:00Z");
    private static final Duration UNTIL_MIDNIGHT_UTC = Duration.ofMinutes(150);

    @Test
    void lastCodeWithinEveryLimitIsAllowed() {
        assertThat(new CodeUsage(79, 59, 4, 4, NOW.minusSeconds(60)).verificationRefusalAt(NOW)).isEmpty();
    }

    @ParameterizedTest
    @CsvSource({"80, 0, 0, 0, WHOLE_APP", "60, 60, 0, 0, WHOLE_APP", "5, 5, 5, 0, LEARNER", "5, 5, 0, 5, LEARNER",
        "80, 60, 5, 5, WHOLE_APP"})
    void eachDailyLimitWaitsForTheNextUtcDay(int all, int verification, int account, int address, Limit limit) {
        var usage = new CodeUsage(all, verification, account, address, NOW.minusSeconds(1));

        assertThat(usage.verificationRefusalAt(NOW)).contains(new Refusal(limit, UNTIL_MIDNIGHT_UTC));
    }

    @Test
    void sameAddressWaitsOneMinuteBetweenCodes() {
        var usage = new CodeUsage(1, 1, 1, 1, NOW.minusSeconds(59));

        assertThat(usage.verificationRefusalAt(NOW)).contains(new Refusal(Limit.LEARNER, Duration.ofSeconds(1)));
    }

    @Test
    void daysStartAtMidnightUtc() {
        assertThat(CodeUsage.startOfDay(NOW)).isEqualTo(Instant.parse("2026-12-22T00:00:00Z"));
    }
}
