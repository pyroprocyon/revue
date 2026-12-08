package com.revue.shared.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.ClassPathResource;
import tools.jackson.databind.json.JsonMapper;

class BrowserRoutesTests {
    @Test
    void thePackagedRoutesRecognizeDeepLinksAndExtractParameters() throws IOException {
        var routes = new BrowserRoutes(new JsonMapper(), new ClassPathResource("navigation/browser-routes.json"));

        assertThat(routes.match("/LIBRARY/decks/new/")).get().extracting(BrowserRoutes.Match::id).isEqualTo("newDeck");
        assertThat(routes.match("/sets/philippine-history")).get().satisfies(route -> {
            assertThat(route.id()).isEqualTo("setPreview");
            assertThat(route.parameters()).containsEntry("setKey", "philippine-history");
        });
        assertThat(routes.match("/missing-page")).isEmpty();
    }

    @Test
    void pagePathsComeFromTheSameDefinitionsAndRequireEveryParameter() throws IOException {
        var routes = routesFrom("""
            {"publicPages":{"home":"/","setPreview":"/reviewers/:setKey"}}
            """);

        assertThat(routes.path("home", Map.of())).isEqualTo("/");
        assertThat(routes.path("setPreview", Map.of("setKey", "philippine-history")))
            .isEqualTo("/reviewers/philippine-history");
        assertThat(routes.path("setPreview", Map.of("setKey", "a/b c"))).isEqualTo("/reviewers/a%2Fb%20c");
        assertThatThrownBy(() -> routes.path("setPreview", Map.of())).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> routes.path("sets", Map.of())).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void changedDefinitionsAdmitTheReplacementAndDropTheRetiredPath() throws IOException {
        var routes = routesFrom(
            """
                {"publicPages":{"home":"/","help":"/guide","setPreview":"/reviewers/:setKey","directory":"/reviewers/about"}}
                """);

        assertThat(routes.match("/guide")).get().extracting(BrowserRoutes.Match::id).isEqualTo("help");
        assertThat(routes.match("/help")).isEmpty();
        assertThat(routes.match("/reviewers/about")).get().extracting(BrowserRoutes.Match::id).isEqualTo("directory");
        assertThat(routes.match("/reviewers/philippine-history")).get()
            .extracting(BrowserRoutes.Match::canonicalPath)
            .isEqualTo("/reviewers/philippine-history");
    }

    @Test
    void ambiguousShapesAndReservedOrUnsupportedPathsFailBeforeServing() {
        assertThatThrownBy(() -> routesFrom("""
            {"publicPages":{"home":"/","setPreview":"/sets/:setKey","other":"/sets/:name"}}
            """)).isInstanceOf(IllegalArgumentException.class).hasMessageContaining("/sets/:name");

        for (String path : new String[] {"/api/new", "/actuator/info", "/assets/new", "/:slug", "/sets/*", "/help/"}) {
            String definitions = """
                {"publicPages":{"home":"/","newPage":"%s"}}
                """.formatted(path);
            assertThatThrownBy(() -> routesFrom(definitions)).isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining(path);
        }
    }

    @Test
    void groupsAndOverlapsMustResolveTheSameWayInReactAndSpring() {
        assertThatThrownBy(() -> routesFrom("""
            {"unmounted":{"home":"/"}}
            """)).isInstanceOf(IllegalArgumentException.class).hasMessageContaining("unmounted");

        assertThatThrownBy(() -> routesFrom("""
            {"publicPages":{"about":"/review/about"},"focusedPages":{"review":"/review/:topic"}}
            """)).isInstanceOf(IllegalArgumentException.class).hasMessageContaining("/review/about");

        assertThatThrownBy(() -> routesFrom("""
            {"publicPages":{"about":"/pages/:name/about","help":"/pages/help/:section"}}
            """)).isInstanceOf(IllegalArgumentException.class).hasMessageContaining("/pages/help/:section");
    }

    private static BrowserRoutes routesFrom(String definitions) throws IOException {
        return new BrowserRoutes(new JsonMapper(), new ByteArrayResource(definitions.getBytes(StandardCharsets.UTF_8)));
    }
}
