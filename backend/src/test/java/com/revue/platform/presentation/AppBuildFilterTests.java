package com.revue.platform.presentation;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.servlet.ServletException;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

@ExtendWith(OutputCaptureExtension.class)
class AppBuildFilterTests {

    private static final String PAGE = """
        <!doctype html><html><head><meta charset="UTF-8" />
        <meta name="revue-build" content="0123456789abcdef" /></head></html>
        """;

    @Test
    void apiResponsesNameThePackagedBuild() throws Exception {
        assertThat(buildHeader(PAGE, "/api/v1/me")).isEqualTo("0123456789abcdef");
    }

    @Test
    void startupLogNamesTheBuildThatStoredTotalsCarry(CapturedOutput output) throws Exception {
        buildHeader(PAGE, "/api/v1/me");

        assertThat(output.getOut()).contains("service.build_loaded", "0123456789abcdef");
    }

    @Test
    void pagesAndFilesNameNoBuild() throws Exception {
        assertThat(buildHeader(PAGE, "/today")).isNull();
        assertThat(buildHeader(PAGE, "/assets/app-test1234.js")).isNull();
    }

    @Test
    void pagesWithoutTheBuildTagNameNoBuild() throws Exception {
        assertThat(buildHeader("<!doctype html><html><head></head></html>", "/api/v1/me")).isNull();
    }

    private static String buildHeader(String page, String path) throws IOException, ServletException {
        var filter = new AppBuildFilter(new ByteArrayResource(page.getBytes(StandardCharsets.UTF_8)));
        var request = new MockHttpServletRequest("GET", path);
        var response = new MockHttpServletResponse();
        filter.doFilter(request, response, new MockFilterChain());
        return response.getHeader(AppBuildFilter.HEADER);
    }
}
