package com.revue.reviews.application;

import java.time.Instant;
import java.time.LocalDate;
import java.util.SortedMap;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Reads a learner's Aces from their review history. */
public interface AceStore {
    /**
     * The learner's reviewed cards. {@code aces} and {@code started} leave out cards in Recently deleted.
     * {@code newAcesByDay} keeps them until they are erased, because the learner did earn those Aces.
     */
    record ReviewedCards(int aces, int started, SortedMap<LocalDate, Integer> newAcesByDay) {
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
     * What the learner remembered, leaving out cards in Recently deleted. {@code best} is null before the first Joker,
     * and when no Joker can be shown. The two never hold the same card: {@code best} gives way to another Joker, and
     * {@code longest} is null when there is no other, and when it wasn't asked for.
     */
    record Memories(int jokersCaught, @Nullable Joker best, @Nullable LongestMemory longest) {
    }

    ReviewedCards reviewedCards(UUID learner);

    Memories memories(UUID learner, boolean withLongest);

    StudyDays studyDays(UUID learner, Instant now);

    /** The day each milestone was reached, kept from before its cards were erased. */
    SortedMap<Integer, LocalDate> keptMilestones(UUID learner);
}
