package com.revue.reviews.domain;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.reviews.domain.MemoryHistory.Count;
import com.revue.reviews.domain.MemoryHistory.Ratings;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class MemoryHistoryTests {
    private static final LocalDate FIRST_DAY = LocalDate.of(2026, 10, 1);

    @Test
    void cardFadesOnItsReviewDayUntilTheNextRightAnswer() {
        var history = historyOf(8, new Card().right(0, 3).right(5, 10));

        assertThat(history.between(day(2), day(2))).isEqualTo(new Count(1, 0, 0));
        assertThat(history.between(day(3), day(3))).isEqualTo(new Count(1, 1, 1));
        assertThat(history.between(day(4), day(4))).isEqualTo(new Count(1, 1, 1));
        assertThat(history.between(day(5), day(5))).as("rescued that day").isEqualTo(new Count(1, 0, 1));
        assertThat(history.between(day(6), day(8))).isEqualTo(new Count(1, 0, 0));
        assertThat(history.nextFading()).contains(day(15));
    }

    @Test
    void missStartsFadingTheSameDayAndWaitsForItsNextReview() {
        var history = historyOf(4, new Card().miss(4, 2), new Card().right(0, 4).miss(4, 1), new Card().miss(0, 1));

        assertThat(history.between(day(4), day(4))).isEqualTo(new Count(3, 3, 3));
        assertThat(history.waiting()).as("the third card can be reviewed today").isEqualTo(2);
        assertThat(history.nextFading()).as("missed cards already fade").isEmpty();
    }

    @Test
    void cardThatFadesTwiceCountsOnceInOneBar() {
        var history = historyOf(6, new Card().right(0, 1).right(1, 2).right(3, 2));

        assertThat(history.between(day(0), day(6))).isEqualTo(new Count(1, 1, 1));
        assertThat(history.between(day(1), day(3))).isEqualTo(new Count(1, 0, 1));
        assertThat(history.between(day(4), day(6))).isEqualTo(new Count(1, 1, 1));
    }

    @Test
    void nothingIsCountedBeforeTheFirstDay() {
        var history = historyOf(1, new Card().right(0, 1));

        assertThat(history.between(day(-9), day(-1))).isEqualTo(new Count(0, 0, 0));
        assertThat(history.between(day(-9), day(0))).isEqualTo(new Count(1, 0, 0));
    }

    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4, 5})
    void everyBarMatchesCountingCardByCard(long seed) {
        var random = new Random(seed);
        int today = 90;
        var cards = IntStream.range(0, 120).mapToObj(_ -> randomCard(random, today)).toArray(Card[]::new);
        var history = historyOf(today, cards);

        for (int length : List.of(1, 3, 7, 30, 91)) {
            for (int start = 0; start <= today; start += length) {
                int end = Math.min(today, start + length - 1);
                assertThat(history.between(day(start), day(end))).as("seed %s, days %s to %s", seed, start, end)
                    .isEqualTo(countedByHand(cards, start, end));
            }
        }
    }

    private static Card randomCard(Random random, int today) {
        var card = new Card();
        int day = random.nextInt(today);
        while (day <= today) {
            int wait = 1 + random.nextInt(random.nextBoolean() ? 4 : 40);
            if (random.nextInt(4) == 0) {
                card.miss(day, wait);
            } else {
                card.right(day, wait);
            }
            day += wait + (random.nextInt(3) == 0 ? random.nextInt(15) : 0);
        }
        return card;
    }

    private static Count countedByHand(Card[] cards, int start, int end) {
        int started = 0;
        int fading = 0;
        int faded = 0;
        for (var card : cards) {
            started += card.reviews.getFirst().day <= end ? 1 : 0;
            fading += card.isFadingAtTheEndOf(end) ? 1 : 0;
            faded += IntStream.rangeClosed(start, end).anyMatch(card::fadesOn) ? 1 : 0;
        }
        return new Count(started, fading, faded);
    }

    private static LocalDate day(int number) {
        return FIRST_DAY.plusDays(number);
    }

    private static MemoryHistory historyOf(int today, Card... cards) {
        var ratings = new ArrayList<Ratings>();
        for (var card : cards) {
            for (var review : card.reviews) {
                int first = review.equals(card.reviews.getFirst()) ? 1 : 0;
                int missed = review.missed ? 1 : 0;
                ratings.add(new Ratings(day(review.day), day(review.next), 1, missed, first, first * missed));
            }
        }
        return new MemoryHistory(ratings, day(today));
    }

    private record Review(int day, int next, boolean missed) {
    }

    private static final class Card {
        private final List<Review> reviews = new ArrayList<>();

        Card right(int day, int wait) {
            reviews.add(new Review(day, day + wait, false));
            return this;
        }

        Card miss(int day, int wait) {
            reviews.add(new Review(day, day + wait, true));
            return this;
        }

        boolean isFadingAtTheEndOf(int day) {
            var latest = reviews.stream().filter(review -> review.day <= day).reduce((_, later) -> later);
            return latest.isPresent() && (latest.get().missed || latest.get().next <= day);
        }

        /** A card rescued today was still fading today. */
        boolean fadesOn(int day) {
            return isFadingAtTheEndOf(day)
                || isFadingAtTheEndOf(day - 1)
                || reviews.stream().skip(1).anyMatch(review -> review.day == day);
        }
    }
}
