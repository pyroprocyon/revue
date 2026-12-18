package com.revue.reviews.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class NewCardPaceTests {
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 16);

    @ParameterizedTest
    @CsvSource({
        // leftToday, dailyLimit, examDay, startable
        "10, 10, 2026-12-21, 50", "20, 20, 2026-12-21, 100", "3, 10, 2026-12-21, 43", "0, 20, 2026-12-21, 80",
        "4, 10, 2026-12-17, 4", "0, 10, 2026-12-17, 0", "10, 10, 2026-12-16, 0", "10, 10, 2026-12-15, 0",
        "10, 10, 2027-12-16, 3650"})
    void countsWhatIsLeftTodayAndEachLaterDayBeforeExamDay(
        int leftToday,
        int dailyLimit,
        LocalDate examDay,
        long startable) {
        assertThat(new NewCardPace(leftToday, dailyLimit).startableBefore(examDay, TODAY)).isEqualTo(startable);
    }
}
