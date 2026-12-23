package com.revue.identity.domain;

import com.revue.identity.domain.CodeUsage.Limit;
import com.revue.identity.domain.CodeUsage.Refusal;
import java.time.Instant;
import java.util.Optional;
import org.jspecify.annotations.Nullable;

/** The codes already made today, which limit the next reset code of one account. */
public record ResetCodeUsage(int all, int forAccount, @Nullable Instant newestForAccount) {
    private static final int CODES_A_DAY_EACH = 2;

    /** The limit that stops another reset code, or nothing when one may be made. */
    public Optional<Refusal> refusalAt(Instant now) {
        if (all >= CodeUsage.ALL_CODES_A_DAY) {
            return Optional.of(new Refusal(Limit.WHOLE_APP, CodeUsage.untilTomorrow(now)));
        }
        if (forAccount >= CODES_A_DAY_EACH) {
            return Optional.of(new Refusal(Limit.LEARNER, CodeUsage.untilTomorrow(now)));
        }
        return CodeUsage.pauseAfter(newestForAccount, now);
    }
}
