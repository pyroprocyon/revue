package com.revue.platform.presentation;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.core.io.Resource;
import org.springframework.http.server.PathContainer;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.pattern.PathPattern;
import org.springframework.web.util.pattern.PathPatternParser;

/**
 * Names the packaged frontend build in every API response. A page opened before a deploy compares it with the build in
 * its own {@code revue-build} meta tag, and loads the current page when that loses the learner nothing. The frontend
 * build writes that tag into index.html, read here once. Without it, as in development, responses name no build. The
 * build is a hash of the packaged files, so the startup line also tells which release a stored build belongs to.
 *
 * <p>It runs before Spring Security, so refusals such as a signed-out 401 name the build too.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
class AppBuildFilter extends OncePerRequestFilter {

    private static final Logger LOG = LoggerFactory.getLogger(AppBuildFilter.class);
    static final String HEADER = "X-Revue-Build";
    private static final Pattern BUILD_TAG = Pattern.compile("<meta name=\"revue-build\" content=\"([0-9a-f]{16})\"");
    private static final PathPattern API = PathPatternParser.defaultInstance.parse("/api/**");

    private final @Nullable String build;

    AppBuildFilter(@Value("classpath:/static/index.html") Resource page) throws IOException {
        build = page.exists() ? buildOf(page.getContentAsString(StandardCharsets.UTF_8)) : null;
        LOG.atInfo()
            .addKeyValue("operation.id", UUID.randomUUID().toString())
            .addKeyValue("event.name", "service.build_loaded")
            .addKeyValue("event.outcome", "observed")
            .addKeyValue("app.build", build == null ? "none" : build)
            .log("Frontend build loaded");
    }

    private static @Nullable String buildOf(String page) {
        var tag = BUILD_TAG.matcher(page);
        return tag.find() ? tag.group(1) : null;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        return build == null || !API.matches(PathContainer.parsePath(path));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
        throws ServletException, IOException {
        if (build != null) {
            response.setHeader(HEADER, build);
        }
        chain.doFilter(request, response);
    }
}
