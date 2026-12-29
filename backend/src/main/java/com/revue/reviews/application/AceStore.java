package com.revue.reviews.application;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Collections;
import java.util.List;
import java.util.SortedMap;
import java.util.TreeMap;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Reads a learner's Aces from their review history. */
public interface AceStore {
    /** Every card the learner ever started, erased ones too. */
    record CardHistory(SortedMap<LocalDate, Integer> newCardsByDay, SortedMap<LocalDate, Integer> newAcesByDay) {
        public CardHistory {
            newCardsByDay = Collections.unmodifiableSortedMap(new TreeMap<>(newCardsByDay));
            newAcesByDay = Collections.unmodifiableSortedMap(new TreeMap<>(newAcesByDay));
        }

        public int started() {
            return total(newCardsByDay);
        }

        public int aces() {
            return total(newAcesByDay);
        }

        private static int total(SortedMap<LocalDate, Integer> countsByDay) {
            return countsByDay.values().stream().mapToInt(Integer::intValue).sum();
        }
    }

    /** How many times the learner rated a card on one Manila day, and how many of those ratings were Good or Easy. */
    record DayRatings(LocalDate day, int ratings, int goodOrEasy) {
    }

    /**
     * The Manila days with a review. {@code count} never goes down, because it keeps the days of erased cards.
     * {@code first} leaves out cards whose undo time has passed, and is null before the first one.
     */
    record StudyDays(int count, @Nullable LocalDate first) {
    }

    /**
     * A card the learner missed and later got right. {@code timesMissed} counts the misses before {@code caughtOn}, and
     * {@code daysBetweenReviews} is the gap just before that day.
     */
    record Joker(String question, int timesMissed, LocalDate caughtOn, int daysBetweenReviews) {
    }

    /** The card with the longest gap that ended in a right answer, not missed or edited since. */
    record LongestMemory(String question, int days) {
    }

    /**
     * What the learner missed and remembered, leaving out cards in Recently deleted. {@code jokersCaught} counts the
     * cards among {@code cardsMissed} that the learner got right on a later day. {@code best} is null before the first
     * Joker, and when no Joker can be shown. The two never hold the same card: {@code best} gives way to another
     * Joker, and {@code longest} is null when there is no other, and when it wasn't asked for.
     */
    record Memories(int cardsMissed, int jokersCaught, @Nullable Joker best, @Nullable LongestMemory longest) {
    }

    CardHistory cardHistory(UUID learner);

    /** The days with a known rating, from the first to the latest, including the kept ratings of erased cards. */
    List<DayRatings> ratingsByDay(UUID learner);

    Memories memories(UUID learner, boolean withLongest);

    /** Cards the learner can still review whose next review is on this day or later. */
    int cardsRestingUntil(UUID learner, LocalDate day);

    StudyDays studyDays(UUID learner, Instant now);

    /** Milestones whose cards were erased before Revue kept the counts of erased cards. */
    SortedMap<Integer, LocalDate> keptMilestones(UUID learner);
}
