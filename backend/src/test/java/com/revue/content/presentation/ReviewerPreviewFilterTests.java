package com.revue.content.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.revue.content.application.PublicSetService;
import com.revue.shared.presentation.BrowserRoutes;
import java.nio.charset.StandardCharsets;
import java.sql.SQLTransientConnectionException;
import java.util.concurrent.Semaphore;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.CannotGetJdbcConnectionException;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import tools.jackson.databind.json.JsonMapper;

class ReviewerPreviewFilterTests {
    @Test
    void anUnavailableCatalogStillLetsTheBrowserOpenTheApp() throws Exception {
        var catalog = mock(PublicSetService.class);
        when(catalog.summaryByShareCode("8")).thenThrow(
            new CannotGetJdbcConnectionException(
                "Failed to obtain JDBC Connection",
                new SQLTransientConnectionException("Connection is not available")));
        var chain = new MockFilterChain();
        var request = new MockHttpServletRequest("GET", "/s/8");
        var response = new MockHttpServletResponse();

        var permits = new Semaphore(1);
        var json = new JsonMapper();
        var routes = new BrowserRoutes(json, new ClassPathResource("navigation/browser-routes.json"));
        new ReviewerPreviewFilter(catalog, permits, json, routes).doFilter(request, response, chain);

        assertThat(permits.availablePermits()).isEqualTo(1);
        assertThat(chain.getRequest()).isSameAs(request);
        assertThat(response.getContentAsByteArray()).isEmpty();
    }

    @Test
    void retiredSharePathAndStaticPageCannotServeReviewerMetadata() throws Exception {
        var json = new JsonMapper();
        var routes = new BrowserRoutes(json, new ByteArrayResource("""
            {"publicPages":{
              "sharedSet":"/share/:shareCode",
              "setPreview":"/sets/:setKey",
              "about":"/sets/about"
            }}
            """.getBytes(StandardCharsets.UTF_8)));
        var catalog = mock(PublicSetService.class);
        var filter = new ReviewerPreviewFilter(catalog, new Semaphore(1), json, routes);

        for (String path : new String[] {"/s/8", "/sets/about"}) {
            var chain = new MockFilterChain();
            var request = new MockHttpServletRequest("GET", path);
            var response = new MockHttpServletResponse();

            filter.doFilter(request, response, chain);

            assertThat(chain.getRequest()).isSameAs(request);
            assertThat(response.getContentAsByteArray()).isEmpty();
        }
        verifyNoInteractions(catalog);
    }
}
