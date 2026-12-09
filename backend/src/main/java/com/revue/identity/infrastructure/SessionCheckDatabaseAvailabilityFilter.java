package com.revue.identity.infrastructure;

import static org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher.pathPattern;

import com.revue.shared.infrastructure.DatabaseAvailabilityFilter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpMethod;
import org.springframework.security.web.util.matcher.OrRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;
import org.springframework.session.web.http.SessionRepositoryFilter;
import org.springframework.stereotype.Component;

@Component
@Order(SessionRepositoryFilter.DEFAULT_ORDER - 1)
class SessionCheckDatabaseAvailabilityFilter extends DatabaseAvailabilityFilter {
    private static final RequestMatcher SESSION_CHECKS = new OrRequestMatcher(
        pathPattern(HttpMethod.GET, "/api/v1/auth/session"),
        pathPattern(HttpMethod.GET, "/api/v1/me"));

    SessionCheckDatabaseAvailabilityFilter(MeterRegistry metrics) {
        super(SESSION_CHECKS, "session_check", metrics.counter("revue.session.database.unavailable"));
    }
}
