package com.revue.funnel.application;

import com.revue.funnel.domain.CountedStep;
import java.util.Map;

/** Stores the daily totals. */
public interface FunnelTotals {
    /** Adds to the stored totals, all of them or none. */
    void add(Map<CountedStep, Long> newTotals);
}
