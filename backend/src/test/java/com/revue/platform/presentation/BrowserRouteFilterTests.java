package com.revue.platform.presentation;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.content.domain.SetDefinition;
import com.revue.content.infrastructure.files.PublicContent;
import com.revue.shared.presentation.BrowserRoutes;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import tools.jackson.databind.json.JsonMapper;

class BrowserRouteFilterTests {
    @Test
    void everyPublishedSetPreviewCanBeIndexed() throws Exception {
        var filter = appFilter();
        for (SetDefinition set : PublicContent.readAndCheck()) {
            var response = new MockHttpServletResponse();

            filter
                .doFilter(new MockHttpServletRequest("GET", "/sets/" + set.setKey()), response, (request, ignored) -> {
                });

            assertThat(response.getHeader("X-Robots-Tag")).as(set.setKey()).isNull();
        }
    }

    @Test
    void appDocumentsRequestedByFileNameAreServedOutsideSearch() throws Exception {
        var filter = appFilter();
        for (String document : new String[] {"/index.html", "/card-browser.html"}) {
            var response = new MockHttpServletResponse();
            var chain = new MockFilterChain();

            filter.doFilter(new MockHttpServletRequest("GET", document), response, chain);

            assertThat(response.getHeader("X-Robots-Tag")).as(document).isEqualTo("noindex");
            assertThat(response.getForwardedUrl()).as(document).isNull();
            assertThat(chain.getRequest()).as(document).isNotNull();
        }
    }

    @Test
    void longPreviewKeysRetainIndexingRulesWithoutRecursiveBacktracking() throws Exception {
        String path = "/sets/" + "a-".repeat(10_000) + "z";
        var valid = new MockHttpServletResponse();
        var invalid = new MockHttpServletResponse();
        var filter = appFilter();

        filter.doFilter(new MockHttpServletRequest("GET", path), valid, (request, response) -> {
        });
        filter.doFilter(new MockHttpServletRequest("GET", path + "-"), invalid, (request, response) -> {
        });

        assertThat(valid.getForwardedUrl()).isEqualTo("/index.html");
        assertThat(valid.getHeader("X-Robots-Tag")).isNull();
        assertThat(invalid.getHeader("X-Robots-Tag")).isEqualTo("noindex");
    }

    @ParameterizedTest
    @CsvSource({"/S/E6EM4B49, /s/e6em4b49", "/s/E6EM4B49, /s/e6em4b49", "/s/e6em4b49., /s/e6em4b49",
        "/s/e6em4b49), /s/e6em4b49", "/s/e6em4b49%20, /s/e6em4b49", "/s/e6em4b49%E2%80%9D., /s/e6em4b49",
        "/s/2A!, /s/2a"})
    void shortLinkCopiedWithMoreThanItsCodeMovesToTheLink(String copied, String link) throws Exception {
        var request = new MockHttpServletRequest("GET", copied);
        request.setQueryString("fbclid=abc");
        var response = new MockHttpServletResponse();

        appFilter().doFilter(request, response, new MockFilterChain());

        assertThat(response.getStatus()).isEqualTo(301);
        assertThat(response.getHeader("Location")).isEqualTo(link + "?fbclid=abc");
    }

    @ParameterizedTest
    @ValueSource(strings = {"/s/e6em4b49", "/s/e6em4b49/", "/s/", "/s/two-words"})
    void shortLinkThatNeedsNoChangeOpensTheApp(String path) throws Exception {
        var response = new MockHttpServletResponse();

        appFilter().doFilter(new MockHttpServletRequest("GET", path), response, new MockFilterChain());

        assertThat(response.getHeader("Location")).isNull();
        assertThat(response.getForwardedUrl()).isEqualTo("/index.html");
    }

    @Test
    void addressThatEndsInAperiodGetsTheAppsNotFoundPage() throws Exception {
        var page = new MockHttpServletResponse();
        var file = new MockHttpServletResponse();

        appFilter().doFilter(new MockHttpServletRequest("GET", "/library."), page, new MockFilterChain());
        appFilter().doFilter(new MockHttpServletRequest("GET", "/s/missing.png"), file, new MockFilterChain());

        assertThat(page.getStatus()).isEqualTo(404);
        assertThat(page.getForwardedUrl()).isEqualTo("/index.html");
        assertThat(file.getForwardedUrl()).isNull();
    }

    @Test
    void searchPagesRequestedWithTrailingSlashMoveToTheirOneAddress() throws Exception {
        var filter = appFilter();
        var setList = new MockHttpServletResponse();
        var preview = new MockHttpServletResponse();
        var sharedLink = new MockHttpServletRequest("GET", "/sets/philippine-history/");
        sharedLink.setQueryString("fbclid=abc");
        var appPage = new MockHttpServletResponse();
        var invalidKey = new MockHttpServletResponse();

        filter.doFilter(new MockHttpServletRequest("GET", "/sets/"), setList, (request, response) -> {
        });
        filter.doFilter(sharedLink, preview, (request, response) -> {
        });
        filter.doFilter(new MockHttpServletRequest("GET", "/review/42/"), appPage, (request, response) -> {
        });
        filter.doFilter(new MockHttpServletRequest("GET", "/sets/Not_A_Key/"), invalidKey, (request, response) -> {
        });

        assertThat(setList.getStatus()).isEqualTo(301);
        assertThat(setList.getHeader("Location")).isEqualTo("/sets");
        assertThat(preview.getStatus()).isEqualTo(301);
        assertThat(preview.getHeader("Location")).isEqualTo("/sets/philippine-history?fbclid=abc");
        assertThat(appPage.getStatus()).isEqualTo(200);
        assertThat(appPage.getForwardedUrl()).isEqualTo("/index.html");
        assertThat(invalidKey.getStatus()).isEqualTo(200);
        assertThat(invalidKey.getHeader("X-Robots-Tag")).isEqualTo("noindex");
    }

    @Test
    void changedConfigurationControlsTheStatusOfDirectVisits() throws Exception {
        var definitions = new ByteArrayResource("""
            {"publicPages":{"home":"/","help":"/guide"}}
            """.getBytes(StandardCharsets.UTF_8));
        var filter = new BrowserRouteFilter(new BrowserRoutes(new JsonMapper(), definitions));
        var current = new MockHttpServletResponse();
        var retired = new MockHttpServletResponse();

        filter.doFilter(new MockHttpServletRequest("GET", "/guide"), current, (request, response) -> {
        });
        filter.doFilter(new MockHttpServletRequest("GET", "/help"), retired, (request, response) -> {
        });

        assertThat(current.getStatus()).isEqualTo(200);
        assertThat(retired.getStatus()).isEqualTo(404);
        assertThat(retired.getForwardedUrl()).isEqualTo("/index.html");
    }

    private static BrowserRouteFilter appFilter() throws Exception {
        return new BrowserRouteFilter(
            new BrowserRoutes(new JsonMapper(), new ClassPathResource("navigation/browser-routes.json")));
    }
}
