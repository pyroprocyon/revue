package com.revue.reviews.infrastructure.web;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.sql.SQLTransientConnectionException;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.security.web.util.matcher.OrRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;
import org.springframework.session.web.http.SessionRepositoryFilter;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/** Pool timeouts can occur in the JDBC session filter before a study request reaches its controller. */
@Component
@Order(SessionRepositoryFilter.DEFAULT_ORDER - 1)
class StudyDatabaseAvailabilityFilter extends OncePerRequestFilter {
    private static final PathPatternRequestMatcher.Builder PATHS = PathPatternRequestMatcher.withDefaults();
    private static final RequestMatcher STUDY = new OrRequestMatcher(
        PATHS.matcher(HttpMethod.GET, "/api/v1/cards/due"),
        PATHS.matcher(HttpMethod.POST, "/api/v1/reviews/{cardId}"));

    private final Counter unavailable;

    StudyDatabaseAvailabilityFilter(MeterRegistry metrics) {
        unavailable = metrics.counter("revue.study.database.unavailable");
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !STUDY.matches(request);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
        throws ServletException, IOException {
        try {
            chain.doFilter(request, response);
        } catch (RuntimeException | ServletException failure) {
            if (response.isCommitted() || !connectionUnavailable(failure)) {
                throw failure;
            }
            unavailable.increment();
            response.resetBuffer();
            response.setStatus(HttpServletResponse.SC_SERVICE_UNAVAILABLE);
            response.setHeader(HttpHeaders.CACHE_CONTROL, "private, no-store");
            response.setHeader(HttpHeaders.RETRY_AFTER, "1");
            response.setContentLength(0);
        }
    }

    private static boolean connectionUnavailable(Throwable failure) {
        for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
            if (cause instanceof SQLTransientConnectionException) {
                return true;
            }
        }
        return false;
    }
}
