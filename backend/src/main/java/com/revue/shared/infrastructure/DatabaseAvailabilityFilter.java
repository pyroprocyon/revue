package com.revue.shared.infrastructure;

import io.micrometer.core.instrument.Counter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.sql.SQLTransientConnectionException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.security.web.util.matcher.RequestMatcher;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Answers 503 with Retry-After when a matched request gets no pooled database connection in time. That happens while
 * a suspended database wakes, and the JDBC session filter can be the first to wait, before the request reaches its
 * controller, so a subclass must run before that filter. Match only requests that are safe to repeat.
 */
public abstract class DatabaseAvailabilityFilter extends OncePerRequestFilter {
    private static final Logger LOG = LoggerFactory.getLogger(DatabaseAvailabilityFilter.class);

    private final RequestMatcher requests;
    private final String endpointGroup;
    private final Counter unavailable;

    protected DatabaseAvailabilityFilter(RequestMatcher requests, String endpointGroup, Counter unavailable) {
        this.requests = requests;
        this.endpointGroup = endpointGroup;
        this.unavailable = unavailable;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !requests.matches(request);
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
            LOG.atWarn()
                .addKeyValue("event.name", "service.database_unavailable")
                .addKeyValue("event.outcome", "failure")
                .addKeyValue("event.reason", "connection_timeout")
                .addKeyValue("endpoint.group", endpointGroup)
                .addKeyValue("http.response.status_code", HttpServletResponse.SC_SERVICE_UNAVAILABLE)
                .log("No database connection was available, so the client was asked to retry");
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
