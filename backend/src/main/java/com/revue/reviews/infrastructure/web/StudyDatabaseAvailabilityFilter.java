package com.revue.reviews.infrastructure.web;

import com.revue.shared.infrastructure.DatabaseAvailabilityFilter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpMethod;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.security.web.util.matcher.OrRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;
import org.springframework.session.web.http.SessionRepositoryFilter;
import org.springframework.stereotype.Component;

@Component
@Order(SessionRepositoryFilter.DEFAULT_ORDER - 1)
class StudyDatabaseAvailabilityFilter extends DatabaseAvailabilityFilter {
    private static final PathPatternRequestMatcher.Builder PATHS = PathPatternRequestMatcher.withDefaults();
    private static final RequestMatcher STUDY = new OrRequestMatcher(
        PATHS.matcher(HttpMethod.GET, "/api/v1/cards/due"),
        PATHS.matcher(HttpMethod.POST, "/api/v1/reviews/{cardId}"));

    StudyDatabaseAvailabilityFilter(MeterRegistry metrics) {
        super(STUDY, "study", metrics.counter("revue.study.database.unavailable"));
    }
}
