package com.revue.reviews.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.Map;
import java.util.TreeMap;
import org.junit.jupiter.api.Test;

class AceMilestonesTests {
    private static final LocalDate FIRST = LocalDate.of(2026, 9, 13);
    private static final LocalDate LATER = LocalDate.of(2026, 10, 14);

    @Test
    void datesEachMilestoneByTheDayTheTotalReachedIt() {
        var reached = AceMilestones.reached(new TreeMap<>(Map.of(FIRST, 24, LATER, 1, LATER.plusDays(1), 74)));

        assertThat(reached).containsExactly(Map.entry(1, FIRST), Map.entry(25, LATER));
    }

    @Test
    void oneDayCanPassSeveralMilestones() {
        var reached = AceMilestones.reached(new TreeMap<>(Map.of(FIRST, 999, LATER, 4001)));

        assertThat(reached.headMap(1000).keySet()).containsExactly(1, 25, 100, 500);
        assertThat(reached.headMap(1000).values()).containsOnly(FIRST);
        assertThat(reached.tailMap(1000)).containsExactly(
            Map.entry(1000, LATER),
            Map.entry(2500, LATER),
            Map.entry(4000, LATER),
            Map.entry(5000, LATER));
    }

    @Test
    void everyTwentyFiveHundredIsMilestoneAfterTheKing() {
        assertThat(AceMilestones.upTo(12_499)).endsWith(5000, 7500, 10_000);
        assertThat(AceMilestones.upTo(0)).isEmpty();
    }

    @Test
    void hasNoMilestoneBeforeTheFirstAce() {
        assertThat(AceMilestones.reached(new TreeMap<>())).isEmpty();
    }
}
