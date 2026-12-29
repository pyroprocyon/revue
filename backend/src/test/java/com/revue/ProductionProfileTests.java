package com.revue;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;

import com.revue.identity.AccountBrowser;
import com.revue.identity.AccountFixtures;
import jakarta.servlet.http.HttpServletRequest;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.core.env.Environment;
import org.springframework.session.web.http.CookieSerializer;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.json.JsonMapper;

/**
 * The production profile, which the Docker image turns on (application-prod.properties). The host's proxy ends HTTPS
 * and forwards plain HTTP, so the app must read the forwarded scheme and mark the session cookie Secure without relying
 * on the request being secure.
 */
@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT)
@AutoConfigureMockMvc
@ActiveProfiles("prod")
@Import({TestcontainersConfiguration.class, ProductionProfileTests.RequestSchemeEndpoint.class})
class ProductionProfileTests {
    private static final String ADDRESS = "203.0.113.7";

    @LocalServerPort
    private int port;

    @Autowired
    private MockMvc mvc;

    @Autowired
    private CookieSerializer cookieSerializer;

    @Autowired
    private Environment environment;

    @Test
    void theSessionCookieIsSecureBehindThePlainHttpProxy() {
        assertThat(SessionAndPoolSettingsTests.writeSessionCookie(cookieSerializer)).contains("Secure");
    }

    @Test
    void publicReviewerPagesAndTrialsComeFromAnHourLongCopy() {
        assertThat(environment.getRequiredProperty("revue.public-reviewers.copy-lifetime", Duration.class))
            .isEqualTo(Duration.ofHours(1));
    }

    @Test
    void visitorsToThePausedSignupPageReadTheDatabaseAtMostOnceAnHour() {
        assertThat(environment.getRequiredProperty("revue.signup.answer-lifetime", Duration.class))
            .isEqualTo(Duration.ofHours(1));
    }

    @Test
    void countsAloneWakeTheDatabaseAtMostEverySixHours() {
        assertThat(environment.getRequiredProperty("revue.daily-totals.longest-wait", Duration.class))
            .isEqualTo(Duration.ofHours(6));
    }

    @Test
    void requestsForwardedFromHttpsCountAsHttps() throws Exception {
        var cookies = AccountFixtures.signedIn(mvc);
        mvc.perform(get(RequestSchemeEndpoint.PATH).cookie(cookies).header("X-Forwarded-Proto", "https"))
            .andExpect(content().string("https"));
        mvc.perform(get(RequestSchemeEndpoint.PATH).cookie(cookies)).andExpect(content().string("http"));
    }

    @Test
    void wrongSignInIsLoggedWithItsNetworkAndWithoutItsAddress(CapturedOutput output) throws Exception {
        var browser = new AccountBrowser(mvc);
        browser.csrf();

        var wrong = browser
            .send(AccountBrowser.login("nobody-has-this", "incorrect").header("CF-Connecting-IP", ADDRESS));

        assertThat(wrong.getResponse().getStatus()).isEqualTo(401);
        assertThat(StructuredEvents.named(output, "auth.login")).singleElement()
            .satisfies(event -> assertThat(event.at("/network/id").asString()).matches("[0-9a-f]{12}"));
        assertThat(output.getAll()).doesNotContain(ADDRESS);
    }

    @ParameterizedTest
    @ValueSource(strings = {"username=%zz&password=incorrect", "username=ana&password=incorrect&x=%zz",
        "username=ana&password=incorrect&a=1&b=2&c=3&d=4&e=5&f=6&g=7", "password=incorrect",
        "username=ana&username=ben&password=incorrect"})
    void brokenSignInFormGetsTheAnswerItGetsWithoutLimits(String form) throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            var limited = signIn(client, form, "CF-Connecting-IP", ADDRESS);
            var unlimited = signIn(client, form);

            assertThat(limited.statusCode()).isEqualTo(unlimited.statusCode()).isBetween(400, 401);
            assertThat(withoutTime(limited)).isEqualTo(withoutTime(unlimited));
        }
    }

    private static String withoutTime(HttpResponse<String> response) {
        return response.body().replaceFirst("\"timestamp\":\"[^\"]+\",", "");
    }

    private HttpResponse<String> signIn(HttpClient client, String form, String... headers) throws Exception {
        var csrf = client.send(request("/api/v1/auth/csrf").build(), HttpResponse.BodyHandlers.ofString());
        var token = JsonMapper.shared().readTree(csrf.body());
        String cookie = csrf.headers().firstValue("Set-Cookie").orElseThrow().split(";")[0];
        var signIn = request("/api/v1/auth/login").header("Cookie", cookie)
            .header(token.get("headerName").asString(), token.get("token").asString())
            .header("Content-Type", "application/x-www-form-urlencoded")
            .POST(HttpRequest.BodyPublishers.ofString(form));
        if (headers.length > 0) {
            signIn.headers(headers);
        }
        return client.send(signIn.build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpRequest.Builder request(String path) {
        return HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path));
    }

    /** A test-only endpoint that reports the scheme the app sees for a request. */
    @TestConfiguration(proxyBeanMethods = false)
    static class RequestSchemeEndpoint {

        static final String PATH = "/api/v1/test/request-scheme";

        @Bean
        RequestSchemeController requestSchemeController() {
            return new RequestSchemeController();
        }
    }

    @RestController
    static class RequestSchemeController {

        @GetMapping(RequestSchemeEndpoint.PATH)
        String scheme(HttpServletRequest request) {
            return request.getScheme();
        }
    }
}
