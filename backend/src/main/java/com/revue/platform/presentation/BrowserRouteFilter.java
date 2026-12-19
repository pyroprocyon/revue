package com.revue.platform.presentation;

import com.revue.shared.presentation.BrowserRoutes;
import com.revue.shared.presentation.BrowserRoutes.Match;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Set;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.server.PathContainer;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.pattern.PathPattern;
import org.springframework.web.util.pattern.PathPatternParser;

/**
 * Serves the React app for browser routes, so reloading a page such as a review session loads the app instead of a 404.
 *
 * <p>A GET or HEAD request outside {@code /api} and {@code /actuator} with no file extension in its last segment gets
 * the app shell. An unrecognized route gets a 404 status with the same shell so React can render its not-found page.
 * File requests pass through to normal static serving, where missing assets get a plain 404.
 *
 * <p>Only the home page, the list of sets and each set's preview, such as {@code /sets/philippine-history}, may appear
 * in search results. The app documents carry shared metadata, so this filter sends a
 * {@code X-Robots-Tag: noindex} header on the other routes, including each set's trial, and on the app documents
 * requested by file name, which copy the home page. A search page requested with a trailing slash is permanently
 * redirected to its one address.
 *
 * <p>The filter runs after Spring Security, whose firewall has already rejected malformed paths, such as encoded
 * slashes or {@code ..} segments.
 */
@Component
class BrowserRouteFilter extends OncePerRequestFilter {

    private static final String INDEX_PAGE = "/index.html";
    private static final String CARD_BROWSER_PAGE = "/card-browser.html";
    private static final Set<String> APP_DOCUMENTS = Set.of(INDEX_PAGE, CARD_BROWSER_PAGE);
    private static final Pattern RESOURCE_ID = Pattern.compile("[1-9]\\d{0,18}");
    private final boolean cardBrowserPagePresent = new ClassPathResource("static" + CARD_BROWSER_PAGE).exists();

    private static final PathPattern API = PathPatternParser.defaultInstance.parse("/api/**");
    private static final PathPattern OPERATIONS = PathPatternParser.defaultInstance.parse("/actuator/**");
    private static final Pattern SET_KEY = Pattern.compile("[a-z0-9]++(?:-[a-z0-9]++)*+");

    private final BrowserRoutes routes;

    BrowserRouteFilter(BrowserRoutes routes) {
        this.routes = routes;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = pathOf(request);
        return !isPageRequest(request.getMethod()) || !(APP_DOCUMENTS.contains(path) || isBrowserRoute(path));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
        throws ServletException, IOException {
        String path = pathOf(request);
        if (APP_DOCUMENTS.contains(path)) {
            keepOutOfSearch(response);
            chain.doFilter(request, response);
            return;
        }
        var route = routes.match(path).orElse(null);
        if (route != null && isSearchPageWithTrailingSlash(route, path)) {
            redirectToCanonicalPath(request, response, route.canonicalPath());
            return;
        }
        if (!isIndexable(route, path)) {
            keepOutOfSearch(response);
        }
        HttpServletRequest forwardedRequest = request;
        if (route == null) {
            response.setStatus(HttpServletResponse.SC_NOT_FOUND);
            if (request.getHeader(HttpHeaders.RANGE) != null) {
                // The static handler would otherwise replace the 404 with a range response.
                forwardedRequest = new RequestHeaderOverride(request, HttpHeaders.RANGE, null);
            }
        }

        var document = cardBrowserPagePresent && route != null && isCardBrowser(route, request)
            ? CARD_BROWSER_PAGE
            : INDEX_PAGE;
        forwardedRequest.getRequestDispatcher(document).forward(forwardedRequest, response);
    }

    private static boolean isCardBrowser(BrowserRoutes.Match route, HttpServletRequest request) {
        if (route.id().equals("deck")) {
            return RESOURCE_ID.matcher(route.parameters().getOrDefault("deckId", "")).matches();
        }
        if (!route.id().equals("library")) {
            return false;
        }
        String reviewer = request.getParameter("set");
        return "saved".equals(request.getParameter("shelf"))
            && reviewer != null
            && RESOURCE_ID.matcher(reviewer).matches();
    }

    private static void keepOutOfSearch(HttpServletResponse response) {
        response.setHeader("X-Robots-Tag", "noindex");
    }

    private static boolean isPageRequest(String method) {
        return HttpMethod.GET.matches(method) || HttpMethod.HEAD.matches(method);
    }

    private static boolean isBrowserRoute(String path) {
        var parsed = PathContainer.parsePath(path);
        if (API.matches(parsed) || OPERATIONS.matches(parsed)) {
            return false;
        }
        String lastSegment = path.substring(path.lastIndexOf('/') + 1);
        return lastSegment.indexOf('.') < 0;
    }

    private static boolean isSearchPageWithTrailingSlash(Match route, String path) {
        String canonicalPath = route.canonicalPath();
        return path.equals(canonicalPath + "/") && isIndexable(route, canonicalPath);
    }

    private static void redirectToCanonicalPath(
        HttpServletRequest request,
        HttpServletResponse response,
        String canonicalPath) {
        String query = request.getQueryString();
        response.setStatus(HttpServletResponse.SC_MOVED_PERMANENTLY);
        response.setHeader(HttpHeaders.LOCATION, query == null ? canonicalPath : canonicalPath + "?" + query);
    }

    private static boolean isIndexable(@Nullable Match route, String path) {
        if (route == null || !path.equals(route.canonicalPath())) {
            return false;
        }
        return switch (route.id()) {
            case "home", "sets" -> true;
            case "setPreview" -> SET_KEY.matcher(route.parameters().getOrDefault("setKey", "")).matches();
            default -> false;
        };
    }

    private static String pathOf(HttpServletRequest request) {
        return request.getRequestURI().substring(request.getContextPath().length());
    }
}
