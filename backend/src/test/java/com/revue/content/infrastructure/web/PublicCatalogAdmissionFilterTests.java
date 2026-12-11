package com.revue.content.infrastructure.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIOException;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import java.io.IOException;
import java.util.concurrent.Semaphore;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class PublicCatalogAdmissionFilterTests {
    private final PublicCatalogAdmissionFilter filter = new PublicCatalogAdmissionFilter(new Semaphore(3, true));

    @Test
    void fullCatalogRejectsBeforeDispatchAndLeavesStudyHealthAndLinkImagesAccessible() throws Exception {
        assertThatIOException().isThrownBy(() -> visit("/api/v1/public-sets", (_, _) -> {
            throw new IOException("Disconnected");
        }));
        var list = visit("/api/v1/public-sets", (_, _) -> {
            var summary = visit("/api/v1/public-sets/key", (_, _) -> {
                var trial = visit("/api/v1/public-sets/key/demo-cards", (_, _) -> checkFullCatalog());
                assertThat(trial.getStatus()).isEqualTo(200);
            });
            assertThat(summary.getStatus()).isEqualTo(200);
        });
        assertThat(list.getStatus()).isEqualTo(200);
    }

    @Test
    void readPermitsComeFromConfigurationAndStartupRejectsFewerThanOne() {
        var context = new ApplicationContextRunner().withUserConfiguration(PublicCatalogAdmissionFilter.class);
        context.withPropertyValues("revue.public-catalog.read-permits=5")
            .run(started -> assertThat(started.getBean(Semaphore.class).availablePermits()).isEqualTo(5));
        context.withPropertyValues("revue.public-catalog.read-permits=0")
            .run(
                started -> assertThat(started).getFailure()
                    .rootCause()
                    .hasMessage("revue.public-catalog.read-permits must be at least 1"));
    }

    private void checkFullCatalog() throws IOException, ServletException {
        var rejected = visit("/api/v1/public-sets/share/1/summary", (_, _) -> {
            throw new AssertionError("Excess catalog request reached the application");
        });
        assertThat(rejected.getStatus()).isEqualTo(503);
        assertThat(rejected.getHeader("Retry-After")).isEqualTo("1");
        assertThat(rejected.getHeader("Cache-Control")).isEqualTo("no-store");
        assertThat(visit("/api/v1/cards/due", (_, response) -> response.flushBuffer()).isCommitted()).isTrue();
        assertThat(
            visit("/api/v1/public-sets/key/link-image/0123456789abcdef.jpg", (_, response) -> response.flushBuffer())
                .isCommitted())
            .isTrue();
        assertThat(visit("/actuator/health", (_, response) -> response.flushBuffer()).isCommitted()).isTrue();
    }

    private MockHttpServletResponse visit(String path, FilterChain chain) throws IOException, ServletException {
        var response = new MockHttpServletResponse();
        filter.doFilter(new MockHttpServletRequest("GET", path), response, chain);
        return response;
    }
}
