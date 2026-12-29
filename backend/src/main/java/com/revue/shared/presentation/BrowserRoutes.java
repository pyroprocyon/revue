package com.revue.shared.presentation;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.http.server.PathContainer;
import org.springframework.stereotype.Component;
import org.springframework.web.util.UriUtils;
import org.springframework.web.util.pattern.PathPattern;
import org.springframework.web.util.pattern.PathPatternParser;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Matches the same browser route definitions that the frontend mounts. */
@Component
public class BrowserRoutes {
    private static final Pattern STATIC_SEGMENT = Pattern.compile("[a-z0-9-]+");
    private static final Pattern PARAMETER = Pattern.compile(":([a-z][a-zA-Z0-9]*)");
    private static final Set<String> RESERVED_ROOTS = Set.of("api", "actuator", "assets");
    private static final Set<String> PUBLIC_LAYOUTS = Set.of("publicPages", "guestPages");
    private static final Set<String> WORKSPACE_LAYOUTS = Set
        .of("signupPages", "accountPages", "libraryPages", "redirects", "focusedPages");

    private final List<Route> routes;

    public BrowserRoutes(JsonMapper json, @Value("classpath:/navigation/browser-routes.json") Resource definitions)
        throws IOException {
        try (var input = definitions.getInputStream()) {
            routes = compile(json.reader().with(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY).readTree(input));
        }
    }

    public Optional<Match> match(String path) {
        if (path.indexOf('.', path.lastIndexOf('/') + 1) >= 0) {
            return Optional.empty();
        }
        String withoutTrailingSlash = path.length() > 1 && path.endsWith("/")
            ? path.substring(0, path.length() - 1)
            : path;
        var parsed = PathContainer.parsePath(withoutTrailingSlash);
        for (Route route : routes) {
            var match = route.pattern().matchAndExtract(parsed);
            if (match != null) {
                return Optional.of(new Match(route.id(), route.template(), match.getUriVariables()));
            }
        }
        return Optional.empty();
    }

    public boolean hasPage(String id) {
        return routes.stream().anyMatch(route -> route.id().equals(id));
    }

    /** Builds a page's path from its route definition, such as {@code /sets/philippine-history}. */
    public String path(String id, Map<String, String> parameters) {
        var route = routes.stream()
            .filter(candidate -> candidate.id().equals(id))
            .findFirst()
            .orElseThrow(() -> new IllegalArgumentException("Unknown browser route: " + id));
        return PARAMETER.matcher(route.template()).replaceAll(parameter -> {
            String value = parameters.get(parameter.group(1));
            if (value == null) {
                throw new IllegalArgumentException("Missing " + parameter.group(1) + " for browser route " + id);
            }
            return Matcher.quoteReplacement(UriUtils.encodePathSegment(value, StandardCharsets.UTF_8));
        });
    }

    private static List<Route> compile(JsonNode definitions) {
        if (!definitions.isObject()) {
            throw new IllegalArgumentException("Expected route groups in browser-routes.json");
        }

        var parser = new PathPatternParser();
        parser.setCaseSensitive(false);
        var ids = new HashSet<String>();
        var compiled = new ArrayList<Route>();

        for (var group : definitions.properties()) {
            boolean publicLayout = requireMountedLayout(group.getKey(), group.getValue());
            for (var entry : group.getValue().properties()) {
                String id = entry.getKey();
                if (!ids.add(id)) {
                    throw new IllegalArgumentException("Duplicate browser route ID: " + id);
                }
                compiled.add(compileRoute(parser, id, entry.getValue(), publicLayout));
            }
        }
        if (compiled.isEmpty()) {
            throw new IllegalArgumentException("Expected at least one browser route");
        }

        for (int index = 0; index < compiled.size(); index++) {
            for (int previous = 0; previous < index; previous++) {
                requireUnambiguous(compiled.get(previous), compiled.get(index));
            }
        }
        compiled.sort(Comparator.comparing(Route::pattern, PathPattern.SPECIFICITY_COMPARATOR));
        return List.copyOf(compiled);
    }

    private static boolean requireMountedLayout(String layout, JsonNode definitions) {
        boolean publicLayout = PUBLIC_LAYOUTS.contains(layout);
        if ((!publicLayout && !WORKSPACE_LAYOUTS.contains(layout)) || !definitions.isObject()) {
            throw new IllegalArgumentException("Invalid browser layout: " + layout);
        }
        return publicLayout;
    }

    private static Route compileRoute(PathPatternParser parser, String id, JsonNode definition, boolean publicLayout) {
        if (!definition.isString()) {
            throw new IllegalArgumentException("Expected a path for browser route " + id);
        }
        String template = definition.asString();
        if (!validPath(template)) {
            throw new IllegalArgumentException("Invalid browser route path: " + template);
        }
        return new Route(id, template, parser.parse(PARAMETER.matcher(template).replaceAll("{$1}")), publicLayout);
    }

    private static boolean validPath(String path) {
        if (path.equals("/")) {
            return true;
        }
        if (!path.startsWith("/")) {
            return false;
        }
        String[] segments = path.substring(1).split("/", -1);
        return STATIC_SEGMENT.matcher(segments[0]).matches()
            && !RESERVED_ROOTS.contains(segments[0])
            && Arrays.stream(segments)
                .allMatch(segment -> STATIC_SEGMENT.matcher(segment).matches() || PARAMETER.matcher(segment).matches());
    }

    private static void requireUnambiguous(Route existing, Route added) {
        String[] existingSegments = existing.template().split("/", -1);
        String[] addedSegments = added.template().split("/", -1);
        if (existingSegments.length != addedSegments.length) {
            return;
        }

        boolean existingMoreSpecific = false;
        boolean addedMoreSpecific = false;
        for (int index = 1; index < existingSegments.length; index++) {
            String current = existingSegments[index];
            String candidate = addedSegments[index];
            boolean currentStatic = !current.startsWith(":");
            boolean candidateStatic = !candidate.startsWith(":");
            if (currentStatic && candidateStatic && !current.equals(candidate)) {
                return;
            }
            existingMoreSpecific |= currentStatic && !candidateStatic;
            addedMoreSpecific |= candidateStatic && !currentStatic;
        }
        // React's public routes are nested under the workspace router's fallback.
        if (existing.publicLayout() != added.publicLayout() || existingMoreSpecific == addedMoreSpecific) {
            throw new IllegalArgumentException(
                "Conflicting browser route paths: " + existing.template() + " and " + added.template());
        }
    }

    private record Route(String id, String template, PathPattern pattern, boolean publicLayout) {
    }

    /** The selected browser page and its path parameters, before resource lookup. */
    public record Match(String id, String template, Map<String, String> parameters) {
        public String canonicalPath() {
            return PARAMETER.matcher(template)
                .replaceAll(parameter -> Matcher.quoteReplacement(parameters.get(parameter.group(1))));
        }
    }
}
