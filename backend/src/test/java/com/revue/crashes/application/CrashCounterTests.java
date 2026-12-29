package com.revue.crashes.application;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.crashes.domain.CrashedPage;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class CrashCounterTests {
    private static final LocalDate FEBRUARY_FIRST = LocalDate.of(2027, 2, 1);
    private static final Instant NOON_IN_MANILA = Instant.parse("2027-02-01T04:00:00Z");
    private static final String BUILD = "0123456789abcdef";

    private final CrashCounter counter = counterAt(NOON_IN_MANILA);

    @Test
    void addsUpTheSamePageAndBuild() {
        counter.count("today", BUILD);
        counter.count("today", BUILD);
        counter.count("deck", BUILD);

        assertThat(counter.takeWaiting()).isEqualTo(Map.of(crashed("today", BUILD), 2L, crashed("deck", BUILD), 1L));
        assertThat(counter.hasWaiting()).isFalse();
    }

    @ParameterizedTest
    @CsvSource({"2027-01-31T15:59:59Z, 2027-01-31", "2027-01-31T16:00:00Z, 2027-02-01"})
    void startsNewDayAtMidnightInManila(Instant moment, LocalDate day) {
        var lateCounter = counterAt(moment);
        lateCounter.count("today", BUILD);

        assertThat(lateCounter.takeWaiting()).containsOnlyKeys(new CrashedPage(day, "today", BUILD));
    }

    @Test
    void madeUpBuildsStopTakingMemoryWhileWaitingPagesStillCount() {
        counter.count("today", BUILD);
        countMadeUpBuilds("a");
        counter.count("today", BUILD);

        assertThat(counter.takeWaiting()).hasSize(CrashCounter.MOST_WAITING).containsEntry(crashed("today", BUILD), 2L);
    }

    @Test
    void failedSavesNeverPassTheLimit() {
        countMadeUpBuilds("a");
        var unsaved = counter.takeWaiting();
        countMadeUpBuilds("b");

        counter.putBack(unsaved);

        assertThat(counter.takeWaiting()).hasSize(CrashCounter.MOST_WAITING);
    }

    @Test
    void unsavedTotalsJoinTheOnesCountedMeanwhile() {
        counter.count("today", BUILD);
        var unsaved = counter.takeWaiting();
        counter.count("today", BUILD);

        counter.putBack(unsaved);

        assertThat(counter.takeWaiting()).containsExactly(Map.entry(crashed("today", BUILD), 2L));
    }

    private void countMadeUpBuilds(String firstDigit) {
        IntStream.range(0, CrashCounter.MOST_WAITING + 50)
            .forEach(number -> counter.count("today", firstDigit + "%015x".formatted(number)));
    }

    private static CrashedPage crashed(String page, String build) {
        return new CrashedPage(FEBRUARY_FIRST, page, build);
    }

    private static CrashCounter counterAt(Instant moment) {
        return new CrashCounter(Clock.fixed(moment, ZoneOffset.UTC));
    }
}
