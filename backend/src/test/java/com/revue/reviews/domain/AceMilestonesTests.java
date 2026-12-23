package com.revue.reviews.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.junit.jupiter.api.Test;

class AceMilestonesTests {
    private static final LocalDate FIRST = LocalDate.of(2026, 9, 13);
    private static final LocalDate LATER = LocalDate.of(2026, 10, 14);

    @Test
    void datesEachMilestoneByTheDayTheTotalReachedIt() {
        var reached = AceMilestones.reached(new TreeMap<>(Map.of(FIRST, 9, LATER, 1, LATER.plusDays(1), 14)));

        assertThat(reached).containsExactly(Map.entry(1, FIRST), Map.entry(10, LATER));
    }

    @Test
    void oneDayCanPassSeveralMilestonesAndEveryThousandCounts() {
        var reached = AceMilestones.reached(new TreeMap<>(Map.of(FIRST, 999, LATER, 2001)));

        assertThat(reached.headMap(1000).keySet()).containsExactlyElementsOf(List.of(1, 10, 25, 50, 100, 250, 500));
        assertThat(reached.headMap(1000).values()).containsOnly(FIRST);
        assertThat(reached.tailMap(1000))
            .containsExactly(Map.entry(1000, LATER), Map.entry(2000, LATER), Map.entry(3000, LATER));
    }

    @Test
    void hasNoMilestoneBeforeTheFirstAce() {
        assertThat(AceMilestones.reached(new TreeMap<>())).isEmpty();
    }
}
