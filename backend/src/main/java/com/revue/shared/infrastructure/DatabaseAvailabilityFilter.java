package com.revue.shared.infrastructure;

import io.micrometer.core.instrument.Counter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.sql.SQLTransientConnectionException;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.security.web.util.matcher.RequestMatcher;
import org.springframework.session.web.http.SessionRepositoryFilter;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Answers 503 with Retry-After when a matched request gets no pooled database connection in time. That happens while
 * a suspended database wakes, and the JDBC session filter can be the first to wait, before the request reaches its
 * controller. Match only requests that are safe to repeat.
 */
@Order(SessionRepositoryFilter.DEFAULT_ORDER - 1)
public abstract class DatabaseAvailabilityFilter extends OncePerRequestFilter {
    private static final Logger LOG = LoggerFactory.getLogger(DatabaseAvailabilityFilter.class);
    private static final String ANSWERED = DatabaseAvailabilityFilter.class.getName() + ".answered";

    private final RequestMatcher requests;
    private final String endpointGroup;
    private final Counter unavailable;

    protected DatabaseAvailabilityFilter(RequestMatcher requests, String endpointGroup, Counter unavailable) {
        this.requests = requests;
        this.endpointGroup = endpointGroup;
        this.unavailable = unavailable;
    }

    /** Whether this filter answered the request, so the log already holds a warning about it. */
    public static boolean answered(HttpServletRequest request) {
        return request.getAttribute(ANSWERED) != null;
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
            Optional<SQLTransientConnectionException> timeout = connectionTimeout(failure);
            if (response.isCommitted() || timeout.isEmpty()) {
                throw failure;
            }
            unavailable.increment();
            request.setAttribute(ANSWERED, true);
            LOG.atWarn()
                .addKeyValue("event.name", "service.database_unavailable")
                .addKeyValue("event.outcome", "failure")
                .addKeyValue("event.reason", "connection_timeout")
                .addKeyValue("error.message", timeout.get().getMessage())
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

    /** The pool's own message records its connection counts; its cause can name the database host. */
    private static Optional<SQLTransientConnectionException> connectionTimeout(Throwable failure) {
        for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
            if (cause instanceof SQLTransientConnectionException timeout) {
                return Optional.of(timeout);
            }
        }
        return Optional.empty();
    }
}
