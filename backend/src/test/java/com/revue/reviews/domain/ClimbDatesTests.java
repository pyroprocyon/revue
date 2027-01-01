package com.revue.reviews.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class ClimbDatesTests {
    private static final LocalDate NEW_YEAR = LocalDate.of(2027, 1, 1);

    @Test
    void shorterTimesEndToday() {
        assertThat(text(ClimbDates.lastSevenDays(NEW_YEAR))).startsWith("1 DAYS: 2026-12-26 to 2026-12-26,")
            .endsWith("2027-01-01 to 2027-01-01");
        assertThat(ClimbDates.lastSevenDays(NEW_YEAR).bars()).hasSize(7);
        assertThat(text(ClimbDates.lastThirtyDays(NEW_YEAR))).startsWith("3 DAYS: 2026-12-03 to 2026-12-05,")
            .endsWith("2026-12-30 to 2027-01-01");
        assertThat(ClimbDates.lastThirtyDays(NEW_YEAR).bars()).hasSize(10);
        assertThat(text(ClimbDates.lastTwelveMonths(NEW_YEAR))).startsWith("1 MONTHS: 2026-02-01 to 2026-02-28,")
            .endsWith("2026-12-01 to 2026-12-31, 2027-01-01 to 2027-01-01");
        assertThat(ClimbDates.lastTwelveMonths(NEW_YEAR).bars()).hasSize(12);
    }

    @Test
    void firstDayHasOneBarOfEachLength() {
        assertThat(ClimbDates.whole(NEW_YEAR, NEW_YEAR)).hasSize(9).allSatisfy(row -> {
            assertThat(row.bars()).hasSize(1);
            assertThat(row.bars().getFirst().end()).isEqualTo(NEW_YEAR);
        });
    }

    @Test
    void wholeHistoryStartsWeeksOnMondayAndMonthsOnTheirFirstDay() {
        var rows = ClimbDates.whole(LocalDate.of(2023, 11, 15), LocalDate.of(2024, 3, 2))
            .stream()
            .map(ClimbDatesTests::text)
            .toList();

        assertThat(rows).hasSize(6);
        assertThat(rows.get(0)).startsWith("7 DAYS: 2023-11-13 to 2023-11-19,").endsWith("2024-02-26 to 2024-03-02");
        assertThat(rows.get(2)).as("a leap year")
            .isEqualTo(
                "1 MONTHS: 2023-11-01 to 2023-11-30, 2023-12-01 to 2023-12-31, 2024-01-01 to 2024-01-31, "
                    + "2024-02-01 to 2024-02-29, 2024-03-01 to 2024-03-02");
        assertThat(rows.get(3)).startsWith("3 MONTHS: 2023-10-01 to 2023-12-31,");
        assertThat(rows.get(4)).startsWith("6 MONTHS: 2023-07-01 to 2023-12-31,");
        assertThat(rows.get(5)).isEqualTo("12 MONTHS: 2023-01-01 to 2023-12-31, 2024-01-01 to 2024-03-02");
    }

    @ParameterizedTest
    @CsvSource({"21, 1 DAYS", "22, 2 DAYS", "1461, 3 MONTHS", "14600, 12 MONTHS"})
    void leavesOutLengthsWithTooManyBars(int daysAgo, String shortest) {
        assertThat(text(ClimbDates.whole(NEW_YEAR.minusDays(daysAgo), NEW_YEAR).getFirst())).startsWith(shortest);
    }

    private static String text(ClimbDates.Row row) {
        return row.length().count() + " " + row.length().unit().name() + ": "
            + row.bars().stream().map(days -> days.start() + " to " + days.end()).collect(Collectors.joining(", "));
    }
}
