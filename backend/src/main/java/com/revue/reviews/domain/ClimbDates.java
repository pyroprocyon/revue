package com.revue.reviews.domain;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.List;

/** Cuts a learner's study history into the bars of Your climb. Every latest bar ends today, even when it isn't full. */
public final class ClimbDates {
    /** The widest row on the page has room for this many. */
    private static final int MOST_BARS = 22;
    private static final int MONTHS_IN_YEAR = 12;
    private static final Length LONGEST = new Length(MONTHS_IN_YEAR, Unit.MONTHS);
    private static final List<Length> LENGTHS = List.of(
        new Length(1, Unit.DAYS),
        new Length(2, Unit.DAYS),
        new Length(3, Unit.DAYS),
        new Length(7, Unit.DAYS),
        new Length(14, Unit.DAYS),
        new Length(1, Unit.MONTHS),
        new Length(3, Unit.MONTHS),
        new Length(6, Unit.MONTHS),
        LONGEST);

    private ClimbDates() {
    }

    /** ChronoUnit can't stand here, because JSON writes its DAYS as "Days". */
    public enum Unit {
        DAYS(ChronoUnit.DAYS),
        MONTHS(ChronoUnit.MONTHS);

        private final ChronoUnit time;

        Unit(ChronoUnit time) {
            this.time = time;
        }
    }

    /** How many days or months one bar covers. */
    public record Length(int count, Unit unit) {
    }

    /** The first and the last day of a bar, both included. */
    public record Days(LocalDate start, LocalDate end) {
    }

    /** Bars of one length, from the earliest to today's. */
    public record Row(Length length, List<Days> bars) {
        public Row {
            bars = List.copyOf(bars);
        }

        public LocalDate start() {
            return bars.getFirst().start();
        }
    }

    public static Row lastSevenDays(LocalDate today) {
        return row(new Length(1, Unit.DAYS), today.minusDays(6), today);
    }

    public static Row lastThirtyDays(LocalDate today) {
        return row(new Length(3, Unit.DAYS), today.minusDays(29), today);
    }

    /** The last 12 calendar months, this one included. */
    public static Row lastTwelveMonths(LocalDate today) {
        return row(new Length(1, Unit.MONTHS), today.withDayOfMonth(1).minusMonths(MONTHS_IN_YEAR - 1L), today);
    }

    /** The whole history in every length that fits a row, from the shortest. The longest length is always there. */
    public static List<Row> whole(LocalDate firstDay, LocalDate today) {
        return LENGTHS.stream()
            .map(length -> row(length, startOfFirstBar(length, firstDay), today))
            .filter(row -> row.bars().size() <= MOST_BARS || row.length().equals(LONGEST))
            .toList();
    }

    /** Weeks start on a Monday, and months, quarters, halves and years on their first day. */
    private static LocalDate startOfFirstBar(Length length, LocalDate firstDay) {
        if (length.unit() == Unit.MONTHS) {
            return firstDay.withDayOfMonth(1).minusMonths((firstDay.getMonthValue() - 1L) % length.count());
        }
        return length.count() < DayOfWeek.values().length
            ? firstDay
            : firstDay.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
    }

    private static Row row(Length length, LocalDate firstStart, LocalDate today) {
        var bars = new ArrayList<Days>();
        LocalDate start = firstStart;
        while (!start.isAfter(today)) {
            LocalDate next = start.plus(length.count(), length.unit().time);
            bars.add(new Days(start, next.isAfter(today) ? today : next.minusDays(1)));
            start = next;
        }
        return new Row(length, bars);
    }
}
