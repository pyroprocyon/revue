package com.revue.identity.infrastructure;

import com.revue.shared.infrastructure.DatabaseAvailabilityFilter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.security.web.util.matcher.OrRequestMatcher;
import org.springframework.stereotype.Component;

/**
 * A learner often comes back from their mail after the database paused. Repeating a confirmation costs at most one of
 * the code's five tries.
 */
@Component
class RecoveryEmailDatabaseAvailabilityFilter extends DatabaseAvailabilityFilter {
    RecoveryEmailDatabaseAvailabilityFilter(MeterRegistry metrics) {
        super(new OrRequestMatcher(AccountRoutes.EMAIL_STATE, AccountRoutes.EMAIL_CONFIRM), "recovery_email",
            metrics.counter("revue.recovery-email.database.unavailable"));
    }
}
