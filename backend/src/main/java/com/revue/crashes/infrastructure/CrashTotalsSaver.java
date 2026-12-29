package com.revue.crashes.infrastructure;

import com.revue.crashes.application.CrashCounter;
import com.revue.crashes.application.CrashTotals;
import com.revue.crashes.domain.CrashedPage;
import com.revue.shared.infrastructure.WaitingTotalsSaver;
import java.time.Clock;
import java.time.Duration;
import java.util.Map;
import javax.sql.DataSource;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
class CrashTotalsSaver extends WaitingTotalsSaver<CrashedPage> {
    private final CrashCounter counter;
    private final CrashTotals totals;

    CrashTotalsSaver(
        CrashCounter counter,
        CrashTotals totals,
        DataSource dataSource,
        Clock clock,
        @Value("${revue.daily-totals.look-every}") Duration lookEvery,
        @Value("${revue.daily-totals.longest-wait}") Duration longestWait) {
        super("page_crash", dataSource, clock, lookEvery, longestWait);
        this.counter = counter;
        this.totals = totals;
    }

    @Override
    protected boolean hasWaiting() {
        return counter.hasWaiting();
    }

    @Override
    protected Map<CrashedPage, Long> takeWaiting() {
        return counter.takeWaiting();
    }

    @Override
    protected void putBack(Map<CrashedPage, Long> unsaved) {
        counter.putBack(unsaved);
    }

    @Override
    protected void store(Map<CrashedPage, Long> newTotals) {
        totals.add(newTotals);
    }
}
