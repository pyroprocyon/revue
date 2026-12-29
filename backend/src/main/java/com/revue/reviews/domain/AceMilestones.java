package com.revue.reviews.domain;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.SortedMap;
import java.util.TreeMap;

/** Aces are the cards a learner will likely still know in a month. Some counts of them are milestones. */
public final class AceMilestones {
    /** A card becomes an Ace the first time its next review is set at least this many days ahead. */
    public static final int MIN_INTERVAL_DAYS = 30;
    /** The Queen comes at 4,000 Aces and the King at 5,000, then the Moon Queen at 7,500 and the Sun King at 10,000. */
    private static final int[] FIRST_MILESTONES = {1, 25, 100, 500, 1000, 2500, 4000, 5000};
    private static final int GAP_AFTER_THE_KING = 2500;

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

    /** Returns every milestone a learner with this many Aces has reached. */
    public static List<Integer> upTo(int aces) {
        var milestones = new ArrayList<Integer>();
        for (int milestone = nextAfter(0); milestone <= aces; milestone = nextAfter(milestone)) {
            milestones.add(milestone);
        }
        return milestones;
    }

    private static int nextAfter(int aces) {
        for (int milestone : FIRST_MILESTONES) {
            if (milestone > aces) {
                return milestone;
            }
        }
        return (aces / GAP_AFTER_THE_KING + 1) * GAP_AFTER_THE_KING;
    }
}
