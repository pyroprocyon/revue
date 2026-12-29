package com.revue.crashes.application;

import com.revue.crashes.domain.CrashedPage;
import java.util.Map;

/** Stores the daily totals. */
public interface CrashTotals {
    /** Adds to the stored totals, all of them or none. */
    void add(Map<CrashedPage, Long> newTotals);
}
