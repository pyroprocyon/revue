package com.revue.reviews.application;

import com.revue.reviews.domain.ClimbDates;
import com.revue.reviews.domain.MemoryHistory;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * What Your climb shows: the learner's started cards, and how many of them were fading, for each choice of time.
 * {@code firstDay} is the day of the first rating of a card they still study.
 * {@code waiting} are the cards fading today that come back only on a later day. {@code nextFading} is the next day on
 * which a safe card starts to fade. A time is null until the learner has studied longer than it covers. {@code all} has
 * the whole history once for every bar length that fits, from the shortest.
 */
public record ClimbMemory(
    LocalDate firstDay,
    Bar today,
    int waiting,
    @Nullable LocalDate nextFading,
    @Nullable Range week,
    @Nullable Range month,
    @Nullable Range year,
    List<Row> all) {
    private static final int WEEK_FROM_DAYS = 15;
    private static final int MONTH_FROM_DAYS = 31;
    private static final int YEAR_FROM_DAYS = 366;
    private static final int WEEK_DAYS = 7;
    private static final int MONTH_DAYS = 30;
    private static final int YEAR_DAYS = 365;
    /** A learner starts many cards in the first week, so a comparison with it would only show that. */
    private static final int DAYS_BEFORE_COMPARING = 7;

    public ClimbMemory {
        all = List.copyOf(all);
    }

    /**
     * {@code started} and {@code fading} are counted at the end of the bar. {@code faded} are the cards that were
     * fading on any of its days, each counted once.
     */
    public record Bar(LocalDate start, LocalDate end, int started, int fading, int faded) {
    }

    /** Bars of one length, from the earliest to today's. */
    public record Row(ClimbDates.Length length, List<Bar> bars) {
        public Row {
            bars = List.copyOf(bars);
        }
    }

    /**
     * {@code total} covers all the bars at once. {@code safeBefore} is how many cards were safe 7, 30 or 365 days ago,
     * and null when that was in the learner's first week.
     */
    public record Range(Bar total, @Nullable Integer safeBefore, Row row) {
    }

    static ClimbMemory of(MemoryHistory history, LocalDate today) {
        long daysSinceFirst = history.firstDay().until(today, ChronoUnit.DAYS) + 1;
        return new ClimbMemory(
            history.firstDay(),
            bar(history, today, today),
            history.waiting(),
            history.nextFading().orElse(null),
            daysSinceFirst < WEEK_FROM_DAYS ? null : range(history, ClimbDates.lastSevenDays(today), today, WEEK_DAYS),
            daysSinceFirst < MONTH_FROM_DAYS
                ? null
                : range(history, ClimbDates.lastThirtyDays(today), today, MONTH_DAYS),
            daysSinceFirst < YEAR_FROM_DAYS
                ? null
                : range(history, ClimbDates.lastTwelveMonths(today), today, YEAR_DAYS),
            ClimbDates.whole(history.firstDay(), today).stream().map(dates -> row(history, dates)).toList());
    }

    private static Range range(MemoryHistory history, ClimbDates.Row dates, LocalDate today, int days) {
        LocalDate before = today.minusDays(days);
        boolean isComparable = !before.isBefore(history.firstDay().plusDays(DAYS_BEFORE_COMPARING));
        return new Range(
            bar(history, dates.start(), today),
            isComparable ? history.between(before, before).safe() : null,
            row(history, dates));
    }

    private static Row row(MemoryHistory history, ClimbDates.Row dates) {
        return new Row(
            dates.length(),
            dates.bars().stream().map(days -> bar(history, days.start(), days.end())).toList());
    }

    private static Bar bar(MemoryHistory history, LocalDate start, LocalDate end) {
        var count = history.between(start, end);
        return new Bar(start, end, count.started(), count.fading(), count.faded());
    }
}
