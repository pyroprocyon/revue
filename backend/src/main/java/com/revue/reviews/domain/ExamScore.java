package com.revue.reviews.domain;

import java.math.BigDecimal;

/**
 * A test score as the learner entered it. Both amounts keep two decimals, so equal scores compare equal.
 *
 * @param score zero through the total
 * @param total above zero, and 100 for a percent
 */
public record ExamScore(BigDecimal score, BigDecimal total, Kind kind) {
    private static final int DECIMALS = 2;
    private static final BigDecimal LARGEST_TOTAL = new BigDecimal("9999.99");
    private static final BigDecimal PERCENT_TOTAL = BigDecimal.valueOf(100);

    /** Whether the learner counted points or a percent. */
    public enum Kind {
        POINTS,
        PERCENT
    }

    public ExamScore {
        if (total.signum() <= 0 || total.compareTo(LARGEST_TOTAL) > 0) {
            throw new IllegalArgumentException("Total is out of range");
        }
        if (score.signum() < 0 || score.compareTo(total) > 0) {
            throw new IllegalArgumentException("Score is out of range");
        }
        if (kind == Kind.PERCENT && total.compareTo(PERCENT_TOTAL) != 0) {
            throw new IllegalArgumentException("A percent is out of 100");
        }
        score = withTwoDecimals(score);
        total = withTwoDecimals(total);
    }

    private static BigDecimal withTwoDecimals(BigDecimal amount) {
        // setScale alone would build a billion-digit number to round 1E-999999999, which fits in a request.
        if (amount.stripTrailingZeros().scale() > DECIMALS) {
            throw new IllegalArgumentException("Amount has more than two decimals");
        }
        return amount.stripTrailingZeros().setScale(DECIMALS);
    }
}
