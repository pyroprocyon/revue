package com.revue.reviews.domain;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;

/**
 * How many started cards were safe or fading on any day. A card starts fading on its review day, or on the day of a
 * miss, and is safe again from the day of its next right answer. Revue takes no rating before a card's review day, so
 * every right answer after the first rating ends one fading and sets the start of the next.
 */
public final class MemoryHistory {
    private final List<Ratings> ratings;
    private final LocalDate firstDay;
    private final LocalDate today;
    private final int[] startedUpTo;
    private final int[] startedFadingUpTo;
    private final int[] rescuedUpTo;
    private final List<Rescue> rescuesThatEnded;

    /**
     * The ratings of one day that set the same next review day. {@code first} are each card's first rating ever, and
     * {@code firstMissed} the ones among them that were misses.
     */
    public record Ratings(LocalDate day, LocalDate nextReview, int all, int missed, int first, int firstMissed) {
        int remembered() {
            return all - missed;
        }

        int rescued() {
            return remembered() - (first - firstMissed);
        }
    }

    /** Cards rescued on the same day that started fading again on the same later day. Days count from the first. */
    private record Rescue(int day, int fadedAgainOn, int cards) {
    }

    /**
     * {@code started} and {@code fading} are counted at the end of the last day. {@code faded} are the cards that were
     * fading on any of the days, each counted once.
     */
    public record Count(int started, int fading, int faded) {
        public int safe() {
            return started - fading;
        }
    }

    /** {@code ratings} has at least one, and none after today. */
    public MemoryHistory(List<Ratings> ratings, LocalDate today) {
        this.ratings = List.copyOf(ratings);
        this.today = today;
        firstDay = this.ratings.stream().map(Ratings::day).min(Comparator.naturalOrder()).orElseThrow();
        int days = Math.toIntExact(firstDay.until(today, ChronoUnit.DAYS)) + 1;
        startedUpTo = new int[days];
        startedFadingUpTo = new int[days];
        rescuedUpTo = new int[days];
        for (var rated : this.ratings) {
            int day = indexOf(rated.day());
            startedUpTo[day] += rated.first();
            startedFadingUpTo[day] += rated.firstMissed();
            rescuedUpTo[day] += rated.rescued();
            if (!rated.nextReview().isAfter(today)) {
                startedFadingUpTo[indexOf(rated.nextReview())] += rated.remembered();
            }
        }
        rescuesThatEnded = this.ratings.stream()
            .filter(rated -> rated.rescued() > 0 && !rated.nextReview().isAfter(today))
            .map(rated -> new Rescue(indexOf(rated.day()), indexOf(rated.nextReview()), rated.rescued()))
            .toList();
        for (int day = 1; day < days; day++) {
            startedUpTo[day] += startedUpTo[day - 1];
            startedFadingUpTo[day] += startedFadingUpTo[day - 1];
            rescuedUpTo[day] += rescuedUpTo[day - 1];
        }
    }

    public LocalDate firstDay() {
        return firstDay;
    }

    public Count between(LocalDate start, LocalDate end) {
        LocalDate dayBefore = start.minusDays(1);
        int fadingBefore = upTo(startedFadingUpTo, dayBefore) - upTo(rescuedUpTo, dayBefore);
        int startedFading = upTo(startedFadingUpTo, end) - upTo(startedFadingUpTo, dayBefore);
        return new Count(
            upTo(startedUpTo, end),
            upTo(startedFadingUpTo, end) - upTo(rescuedUpTo, end),
            fadingBefore + startedFading - fadedAgainBetween(start, end));
    }

    /** Cards that were rescued in this time and then started fading again in it. */
    private int fadedAgainBetween(LocalDate start, LocalDate end) {
        int firstIndex = indexOf(start);
        int lastIndex = indexOf(end);
        int cards = 0;
        for (var rescue : rescuesThatEnded) {
            if (rescue.day() >= firstIndex && rescue.fadedAgainOn() <= lastIndex) {
                cards += rescue.cards();
            }
        }
        return cards;
    }

    /** Fading cards that come back only after today, because the learner just missed them. */
    public int waiting() {
        return ratings.stream().filter(rated -> rated.nextReview().isAfter(today)).mapToInt(Ratings::missed).sum();
    }

    /** The next day on which a safe card starts to fade. */
    public Optional<LocalDate> nextFading() {
        return ratings.stream()
            .filter(rated -> rated.remembered() > 0)
            .map(Ratings::nextReview)
            .filter(day -> day.isAfter(today))
            .min(Comparator.naturalOrder());
    }

    private int indexOf(LocalDate day) {
        return Math.toIntExact(firstDay.until(day, ChronoUnit.DAYS));
    }

    private int upTo(int[] runningTotals, LocalDate day) {
        return day.isBefore(firstDay) ? 0 : runningTotals[indexOf(day)];
    }
}
