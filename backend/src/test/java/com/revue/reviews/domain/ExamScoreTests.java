package com.revue.reviews.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

import java.math.BigDecimal;
import java.time.Duration;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class ExamScoreTests {
    @Test
    void equalAmountsMakeEqualScoresHoweverTheyWereTyped() {
        assertThat(score("42.5", "5E+1", ExamScore.Kind.POINTS))
            .isEqualTo(score("42.500", "50", ExamScore.Kind.POINTS));
    }

    @ParameterizedTest
    @CsvSource({"-0.01, 50, POINTS", "50.01, 50, POINTS", "0, 0, POINTS", "1, 10000, POINTS", "42.555, 50, POINTS",
        "42, 50.001, POINTS", "42, 50, PERCENT"})
    void refusesAmountsOutsideTheRules(String score, String total, ExamScore.Kind kind) {
        assertThatIllegalArgumentException().isThrownBy(() -> score(score, total, kind));
    }

    @ParameterizedTest
    @CsvSource({"1E-999999999, 50", "1, 1E+999999999", "1, 1E-999999999"})
    void refusesExtremeExponentsWithoutExpandingThem(String score, String total) {
        Assertions.assertTimeoutPreemptively(
            Duration.ofSeconds(2),
            () -> assertThatIllegalArgumentException().isThrownBy(() -> score(score, total, ExamScore.Kind.POINTS)));
    }

    private static ExamScore score(String score, String total, ExamScore.Kind kind) {
        return new ExamScore(new BigDecimal(score), new BigDecimal(total), kind);
    }
}
