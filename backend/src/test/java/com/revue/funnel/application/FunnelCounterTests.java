package com.revue.funnel.application;

import static com.revue.funnel.domain.FunnelStep.OPEN;
import static com.revue.funnel.domain.FunnelStep.SIGNUP;
import static com.revue.funnel.domain.FunnelStep.TRIAL_START;
import static org.assertj.core.api.Assertions.assertThat;

import com.revue.funnel.domain.CountedStep;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class FunnelCounterTests {
    private static final LocalDate FEBRUARY_FIRST = LocalDate.of(2027, 2, 1);
    private static final Instant NOON_IN_MANILA = Instant.parse("2027-02-01T04:00:00Z");

    private final FunnelCounter counter = counterAt(NOON_IN_MANILA);

    @Test
    void addsUpTheSameStepReviewerAndTag() {
        counter.count(OPEN, "human-body", "fb-bio");
        counter.count(OPEN, "human-body", "fb-bio");
        counter.count(TRIAL_START, "human-body", "fb-bio");

        assertThat(counter.takeWaiting()).isEqualTo(
            Map.of(
                new CountedStep(FEBRUARY_FIRST, OPEN, "human-body", "fb-bio"),
                2L,
                new CountedStep(FEBRUARY_FIRST, TRIAL_START, "human-body", "fb-bio"),
                1L));
        assertThat(counter.hasWaiting()).isFalse();
    }

    @ParameterizedTest
    @CsvSource({"2027-01-31T15:59:59Z, 2027-01-31", "2027-01-31T16:00:00Z, 2027-02-01"})
    void startsNewDayAtMidnightInManila(Instant moment, LocalDate day) {
        var lateCounter = counterAt(moment);
        lateCounter.count(OPEN, null, null);

        assertThat(lateCounter.takeWaiting()).containsOnlyKeys(new CountedStep(day, OPEN, "", "none"));
    }

    @Test
    void madeUpTagsStopTakingMemoryButEveryStepIsStillCounted() {
        IntStream.range(0, FunnelCounter.MOST_WAITING + 50)
            .forEach(number -> counter.count(OPEN, "human-body", "made-up-" + number));
        counter.count(OPEN, "human-body", "made-up-0");
        counter.count(SIGNUP, "human-body", "fb-bio");

        var waiting = counter.takeWaiting();
        assertThat(waiting).hasSize(FunnelCounter.MOST_WAITING + 2)
            .containsEntry(new CountedStep(FEBRUARY_FIRST, OPEN, "", "unknown"), 50L)
            .containsEntry(new CountedStep(FEBRUARY_FIRST, OPEN, "human-body", "made-up-0"), 2L)
            .containsEntry(new CountedStep(FEBRUARY_FIRST, SIGNUP, "human-body", "fb-bio"), 1L);
    }

    @Test
    void unsavedTotalsJoinTheStepsCountedMeanwhile() {
        counter.count(OPEN, "human-body", null);
        var unsaved = counter.takeWaiting();
        counter.count(OPEN, "human-body", null);

        counter.putBack(unsaved);

        assertThat(counter.takeWaiting())
            .containsExactly(Map.entry(new CountedStep(FEBRUARY_FIRST, OPEN, "human-body", "none"), 2L));
    }

    @Test
    void remembersNewSignupUntilTheTotalsAreTaken() {
        counter.count(OPEN, null, null);
        assertThat(counter.hasNewSignup()).isFalse();
        counter.count(SIGNUP, null, null);
        assertThat(counter.hasNewSignup()).isTrue();

        counter.putBack(counter.takeWaiting());

        assertThat(counter.hasNewSignup()).isFalse();
        assertThat(counter.hasWaiting()).isTrue();
    }

    @Test
    void losesNoStepWhenVisitorsAndSavesOverlap() {
        int visitors = 4;
        int opens = 5_000;
        long saved = 0;
        try (var threads = Executors.newFixedThreadPool(visitors)) {
            IntStream.range(0, visitors)
                .forEach(
                    _ -> threads
                        .submit(() -> IntStream.range(0, opens).forEach(_ -> counter.count(OPEN, "human-body", null))));
            threads.shutdown();
            while (!threads.isTerminated()) {
                saved += total(counter.takeWaiting());
            }
        }
        saved += total(counter.takeWaiting());

        assertThat(saved).isEqualTo((long) visitors * opens);
    }

    private static long total(Map<CountedStep, Long> totals) {
        return totals.values().stream().mapToLong(Long::longValue).sum();
    }

    private static FunnelCounter counterAt(Instant moment) {
        return new FunnelCounter(Clock.fixed(moment, ZoneOffset.UTC));
    }
}
