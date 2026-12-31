package com.revue.content.infrastructure.web;

import com.revue.shared.infrastructure.BoundedAdmission;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Duration;
import java.util.concurrent.Semaphore;
import org.springframework.context.annotation.Bean;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpHeaders;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.security.web.util.matcher.OrRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * The public read permits leave connections for learner requests, including their JDBC session checks. A link image
 * takes a permit only for its catalog read, so drawing it doesn't hold one.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 40)
class PublicCatalogAdmissionFilter extends OncePerRequestFilter {
    private final BoundedAdmission permits;
    private final RequestMatcher catalog = new OrRequestMatcher(
        PathPatternRequestMatcher.withDefaults().matcher("/api/v1/public-sets/**"),
        PathPatternRequestMatcher.withDefaults().matcher("/api/v1/shared-decks/*"),
        PathPatternRequestMatcher.withDefaults().matcher("/sitemap.xml"));
    private final RequestMatcher linkImage = PathPatternRequestMatcher.withDefaults()
        .matcher("/api/v1/public-sets/*/link-image/*");

    PublicCatalogAdmissionFilter(Semaphore publicCatalogPermits) {
        permits = new BoundedAdmission(publicCatalogPermits, 1, Duration.ofMillis(200));
    }

    @Bean
    static Semaphore publicCatalogPermits(Environment environment) {
        int permits = environment.getRequiredProperty("revue.public-catalog.read-permits", Integer.class);
        if (permits < 1) {
            throw new IllegalArgumentException("revue.public-catalog.read-permits must be at least 1");
        }
        return new Semaphore(permits, true);
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String method = request.getMethod();
        return !("GET".equals(method) || "HEAD".equals(method))
            || !catalog.matches(request)
            || linkImage.matches(request);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
        throws ServletException, IOException {
        if (!permits.tryAcquire()) {
            response.setStatus(HttpServletResponse.SC_SERVICE_UNAVAILABLE);
            response.setHeader(HttpHeaders.RETRY_AFTER, "1");
            response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
            return;
        }
        try {
            chain.doFilter(request, response);
        } finally {
            permits.release();
        }
    }
}
