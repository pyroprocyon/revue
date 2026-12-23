package com.revue.identity.infrastructure;

import com.revue.shared.infrastructure.DatabaseAvailabilityFilter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.security.web.util.matcher.OrRequestMatcher;
import org.springframework.stereotype.Component;

/**
 * A learner who can't sign in is often the first visitor after the database paused. Nothing is queued before the first
 * read, so asking for a code is safe to repeat. Repeating a confirmation costs at most one of the code's five tries.
 */
@Component
class PasswordResetDatabaseAvailabilityFilter extends DatabaseAvailabilityFilter {
    PasswordResetDatabaseAvailabilityFilter(MeterRegistry metrics) {
        super(new OrRequestMatcher(AccountRoutes.PASSWORD_RESET_REQUEST, AccountRoutes.PASSWORD_RESET_CONFIRM),
            "password_reset", metrics.counter("revue.password-reset.database.unavailable"));
    }
}
