package com.revue.platform.infrastructure;

import com.zaxxer.hikari.HikariDataSource;
import com.zaxxer.hikari.HikariPoolMXBean;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.sql.SQLException;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.session.web.http.CookieSerializer;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Starts opening a database connection when a page request carries a session cookie and the pool holds none.
 *
 * <p>The hosted database pauses after five idle minutes, and the pool closes idle connections after one. On
 * December 12, 2026, 31 of the 34 API requests slower than 0.8 seconds arrived in the same minute as a database
 * start. The page itself needs no database, so opening the connection here lets that wait overlap with the browser
 * downloading the app. Crawlers and signed-out visitors send no session cookie, so they still leave the database
 * paused.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 2)
class SignedInPageDatabaseWake extends OncePerRequestFilter {
    private static final Logger LOG = LoggerFactory.getLogger(SignedInPageDatabaseWake.class);

    private static final String EVENT_NAME = "service.database_wake";

    private final DataSource dataSource;
    private final CookieSerializer sessionCookies;
    private final AtomicBoolean opening = new AtomicBoolean();

    SignedInPageDatabaseWake(DataSource dataSource, CookieSerializer sessionCookies) {
        this.dataSource = dataSource;
        this.sessionCookies = sessionCookies;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !isPageRequest(request) || sessionCookies.readCookieValues(request).isEmpty();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
        throws ServletException, IOException {
        if (poolHoldsNoConnection() && opening.compareAndSet(false, true)) {
            Thread.ofVirtual().name("database-wake").start(this::openConnection);
        }
        chain.doFilter(request, response);
    }

    private static boolean isPageRequest(HttpServletRequest request) {
        String accepted = request.getHeader(HttpHeaders.ACCEPT);
        return HttpMethod.GET.matches(request.getMethod())
            && accepted != null
            && accepted.contains(MediaType.TEXT_HTML_VALUE);
    }

    private boolean poolHoldsNoConnection() {
        try {
            HikariPoolMXBean pool = dataSource.unwrap(HikariDataSource.class).getHikariPoolMXBean();
            return pool == null || pool.getTotalConnections() == 0;
        } catch (SQLException _) {
            return false;
        }
    }

    private void openConnection() {
        long started = System.nanoTime();
        String operationId = UUID.randomUUID().toString();
        try {
            dataSource.getConnection().close();
            LOG.atInfo()
                .addKeyValue("operation.id", operationId)
                .addKeyValue("event.name", EVENT_NAME)
                .addKeyValue("event.outcome", "success")
                .addKeyValue("event.duration", System.nanoTime() - started)
                .log("Opened a database connection while a signed-in page loaded");
        } catch (SQLException | RuntimeException failure) {
            LOG.atWarn()
                .addKeyValue("operation.id", operationId)
                .addKeyValue("event.name", EVENT_NAME)
                .addKeyValue("event.outcome", "failure")
                .addKeyValue("event.duration", System.nanoTime() - started)
                .addKeyValue("error.type", failure.getClass().getName())
                .log("No database connection opened while a signed-in page loaded");
        } finally {
            opening.set(false);
        }
    }
}
