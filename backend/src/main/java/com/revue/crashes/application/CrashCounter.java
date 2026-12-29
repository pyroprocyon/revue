package com.revue.crashes.application;

import com.revue.crashes.domain.CrashedPage;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.Map;
import org.springframework.stereotype.Service;

/** Counts error screens in memory, so that a crash never waits for the database or wakes it. */
@Service
public class CrashCounter {
    /**
     * Bounds the memory and rows that made-up builds can take. Every page of two builds over midnight needs about 120.
     */
    static final int MOST_WAITING = 200;
    private static final ZoneId MANILA = ZoneId.of("Asia/Manila");

    private final Clock clock;
    private Map<CrashedPage, Long> waiting = new HashMap<>();

    public CrashCounter(Clock clock) {
        this.clock = clock;
    }

    /** Once the limit is reached, counts only what is already waiting, until the next save. */
    public synchronized void count(String page, String build) {
        add(new CrashedPage(LocalDate.ofInstant(clock.instant(), MANILA), page, build), 1);
    }

    public synchronized boolean hasWaiting() {
        return !waiting.isEmpty();
    }

    /** Hands over the waiting totals. The caller saves them or puts them back. */
    public synchronized Map<CrashedPage, Long> takeWaiting() {
        var taken = waiting;
        waiting = new HashMap<>();
        return taken;
    }

    public synchronized void putBack(Map<CrashedPage, Long> unsaved) {
        unsaved.forEach(this::add);
    }

    private void add(CrashedPage crashed, long times) {
        if (waiting.size() < MOST_WAITING || waiting.containsKey(crashed)) {
            waiting.merge(crashed, times, Long::sum);
        }
    }
}
