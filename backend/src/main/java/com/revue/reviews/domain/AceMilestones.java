package com.revue.reviews.domain;

import java.time.LocalDate;
import java.util.SortedMap;
import java.util.TreeMap;

/** Aces are the cards a learner will likely still know in a month. Some counts of them are milestones. */
public final class AceMilestones {
    /** A card becomes an Ace the first time its next review is set at least this many days ahead. */
    public static final int MIN_INTERVAL_DAYS = 30;
    private static final int[] BEFORE_THE_FIRST_THOUSAND = {1, 10, 25, 50, 100, 250, 500};
    private static final int THOUSAND = 1000;

    private AceMilestones() {
    }

    /** Returns the day each milestone was reached, by its number of Aces. */
    public static SortedMap<Integer, LocalDate> reached(SortedMap<LocalDate, Integer> newAcesByDay) {
        var reached = new TreeMap<Integer, LocalDate>();
        int aces = 0;
        int next = nextAfter(0);
        for (var day : newAcesByDay.entrySet()) {
            aces += day.getValue();
            while (aces >= next) {
                reached.put(next, day.getKey());
                next = nextAfter(next);
            }
        }
        return reached;
    }

    private static int nextAfter(int aces) {
        for (int milestone : BEFORE_THE_FIRST_THOUSAND) {
            if (milestone > aces) {
                return milestone;
            }
        }
        return (aces / THOUSAND + 1) * THOUSAND;
    }
}
