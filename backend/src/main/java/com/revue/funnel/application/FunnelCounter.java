package com.revue.funnel.application;

import com.revue.funnel.domain.CountedStep;
import com.revue.funnel.domain.FunnelStep;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.Map;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;

/** Counts steps in memory, so that a signed-out visit never waits for the database or wakes it. */
@Service
public class FunnelCounter {
    /**
     * Bounds the memory that made-up tags and reviewers can take. Signups don't count toward it, because a script that
     * filled it would otherwise hide where real accounts came from.
     */
    static final int MOST_WAITING = 1_000;
    private static final ZoneId MANILA = ZoneId.of("Asia/Manila");

    private final Clock clock;
    private Map<CountedStep, Long> waiting = new HashMap<>();
    private boolean newSignupWaiting;

    public FunnelCounter(Clock clock) {
        this.clock = clock;
    }

    /** Returns false for a step that a page can't report. */
    public boolean countReported(String step, @Nullable String reviewer, @Nullable String tag) {
        var reported = FunnelStep.reportedByPage(step);
        reported.ifPresent(known -> count(known, reviewer, tag));
        return reported.isPresent();
    }

    public void countSignup(@Nullable String reviewer, @Nullable String tag) {
        count(FunnelStep.SIGNUP, reviewer, tag);
    }

    synchronized void count(FunnelStep step, @Nullable String reviewer, @Nullable String tag) {
        add(CountedStep.of(LocalDate.ofInstant(clock.instant(), MANILA), step, reviewer, tag), 1);
        if (step == FunnelStep.SIGNUP) {
            newSignupWaiting = true;
        }
    }

    public synchronized boolean hasWaiting() {
        return !waiting.isEmpty();
    }

    /** True from a signup until the next {@link #takeWaiting()}, even if saving what it took fails. */
    public synchronized boolean hasNewSignup() {
        return newSignupWaiting;
    }

    /** Hands over the waiting totals. The caller saves them or puts them back. */
    public synchronized Map<CountedStep, Long> takeWaiting() {
        var taken = waiting;
        waiting = new HashMap<>();
        newSignupWaiting = false;
        return taken;
    }

    public synchronized void putBack(Map<CountedStep, Long> unsaved) {
        unsaved.forEach(this::add);
    }

    private void add(CountedStep counted, long times) {
        boolean noRoom = waiting.size() >= MOST_WAITING
            && !waiting.containsKey(counted)
            && counted.step() != FunnelStep.SIGNUP;
        waiting.merge(noRoom ? counted.withoutDetails() : counted, times, Long::sum);
    }
}
