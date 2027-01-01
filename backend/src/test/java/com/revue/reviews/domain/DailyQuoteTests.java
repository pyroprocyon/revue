package com.revue.reviews.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class DailyQuoteTests {
    /** More would need a fifth line beside the chart on a tablet. */
    private static final int LONGEST_QUOTE = 65;
    private static final int DAYS_BEFORE_AN_AUTHOR_RETURNS = 3;
    private static final LocalDate NEW_YEAR = LocalDate.of(2027, 1, 1);

    @Test
    void everyDayHasAnotherQuoteUntilTheListStartsAgain() {
        int days = DailyQuote.all().size();
        var quotes = IntStream.range(0, days).mapToObj(day -> DailyQuote.on(NEW_YEAR.plusDays(day)).text()).toList();

        assertThat(quotes).hasSizeGreaterThanOrEqualTo(365).doesNotHaveDuplicates();
        assertThat(DailyQuote.on(NEW_YEAR.plusDays(days))).isEqualTo(DailyQuote.on(NEW_YEAR));
        assertThat(DailyQuote.on(LocalDate.of(1969, 12, 31))).as("before the first day a computer counts").isNotNull();
    }

    @Test
    void everyQuoteFitsTheCardAndNamesItsAuthor() {
        assertThat(DailyQuote.all()).allSatisfy(quote -> {
            assertThat(quote.text()).hasSizeBetween(10, LONGEST_QUOTE)
                .matches("\\p{Lu}.*[.!?]")
                .doesNotContain("\"", "'");
            assertThat(quote.author()).isNotBlank().isEqualTo(quote.author().strip());
            assertThat(quote.year())
                .satisfiesAnyOf(year -> assertThat(year).isNull(), year -> assertThat(year).isBetween(1500, 1929));
        });
    }

    @Test
    void anAuthorNeverReturnsWithinThreeDays() {
        var authors = DailyQuote.all().stream().map(DailyQuote::author).toList();
        for (int day = 0; day < authors.size(); day++) {
            for (int later = 1; later <= DAYS_BEFORE_AN_AUTHOR_RETURNS; later++) {
                assertThat(authors.get((day + later) % authors.size())).as("%s days after line %s", later, day + 1)
                    .isNotEqualTo(authors.get(day));
            }
        }
    }
}
