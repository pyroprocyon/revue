package com.revue.reviews.domain;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;

/**
 * The learner's new-card allowance, which every deck and saved reviewer shares.
 *
 * @param leftToday new cards today's allowance still has room for
 * @param dailyLimit new cards allowed on each later day
 */
public record NewCardPace(int leftToday, int dailyLimit) {
    /** Counts today and each later day before exam day. Exam day itself adds nothing. */
    public long startableBefore(LocalDate examDay, LocalDate today) {
        long studyDays = ChronoUnit.DAYS.between(today, examDay);
        return studyDays < 1 ? 0 : leftToday + (studyDays - 1) * dailyLimit;
    }
}
