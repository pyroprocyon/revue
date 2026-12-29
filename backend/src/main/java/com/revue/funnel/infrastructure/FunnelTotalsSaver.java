package com.revue.funnel.infrastructure;

import com.revue.funnel.application.FunnelCounter;
import com.revue.funnel.application.FunnelTotals;
import com.revue.funnel.domain.CountedStep;
import com.revue.shared.infrastructure.WaitingTotalsSaver;
import java.time.Clock;
import java.time.Duration;
import java.util.Map;
import javax.sql.DataSource;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Saves the counted steps, soon after a signup or when another reason comes up. */
@Component
class FunnelTotalsSaver extends WaitingTotalsSaver<CountedStep> {
    private final FunnelCounter counter;
    private final FunnelTotals totals;

    FunnelTotalsSaver(
        FunnelCounter counter,
        FunnelTotals totals,
        DataSource dataSource,
        Clock clock,
        @Value("${revue.daily-totals.look-every}") Duration lookEvery,
        @Value("${revue.daily-totals.longest-wait}") Duration longestWait) {
        super("funnel", dataSource, clock, lookEvery, longestWait);
        this.counter = counter;
        this.totals = totals;
    }

    @Override
    protected boolean hasWaiting() {
        return counter.hasWaiting();
    }

    @Override
    protected boolean shouldSaveSoon() {
        return counter.hasNewSignup();
    }

    @Override
    protected Map<CountedStep, Long> takeWaiting() {
        return counter.takeWaiting();
    }

    @Override
    protected void putBack(Map<CountedStep, Long> unsaved) {
        counter.putBack(unsaved);
    }

    @Override
    protected void store(Map<CountedStep, Long> newTotals) {
        totals.add(newTotals);
    }
}
