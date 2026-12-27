package com.revue.funnel.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

class CountedStepTests {
    private static final LocalDate DAY = LocalDate.of(2027, 2, 1);

    @ParameterizedTest
    @CsvSource(nullValues = "null", value = {"null, none", "'', none", "' ', none", "fb-bio, fb-bio", "FB-Bio, fb-bio",
        "a, a", "abcdefghijklmnopqrstuvwx, abcdefghijklmnopqrstuvwx", "abcdefghijklmnopqrstuvwxy, unknown",
        "-fb, unknown", "fb bio, unknown", "'fb-bio,fb-bio', unknown", "ñ, unknown"})
    void readsAnyTagWithoutRefusingIt(String sent, String counted) {
        assertThat(CountedStep.of(DAY, FunnelStep.OPEN, null, sent).tag()).isEqualTo(counted);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "Human-Body", "human body", "../sets", "a\0b"})
    void leavesOutImpossibleReviewers(String reviewer) {
        assertThat(CountedStep.of(DAY, FunnelStep.OPEN, reviewer, null).reviewer()).isEmpty();
    }

    @Test
    void leavesOutReviewersTooLongToExist() {
        assertThat(CountedStep.of(DAY, FunnelStep.OPEN, "a".repeat(8_000), null).reviewer()).isEmpty();
    }

    @Test
    void pageCannotReportSignups() {
        assertThat(FunnelStep.reportedByPage("signup")).isEmpty();
        assertThat(FunnelStep.reportedByPage("trial_finish")).contains(FunnelStep.TRIAL_FINISH);
    }
}
