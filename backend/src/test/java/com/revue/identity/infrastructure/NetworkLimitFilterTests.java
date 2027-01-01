package com.revue.identity.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.revue.identity.EmailTestConfiguration.AdjustableClock;
import com.revue.identity.infrastructure.NetworkLimitSettings.Mode;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Duration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import tools.jackson.databind.json.JsonMapper;

@ExtendWith(OutputCaptureExtension.class)
class NetworkLimitFilterTests {
    private static final String HEADER = "CF-Connecting-IP";
    private static final String CLASSROOM = "203.0.113.7";
    private static final String MOBILE_DATA = "198.51.100.23";
    private static final String LOGIN = "/api/v1/auth/login";
    private static final String REGISTER = "/api/v1/auth/register";
    private static final String LIMIT_REACHED = "A network reached a limit";

    private final AdjustableClock clock = new AdjustableClock();
    private final SimpleMeterRegistry metrics = new SimpleMeterRegistry();
    private NetworkLimitFilter filter = filter(Mode.ENFORCE, 1);

    @BeforeEach
    void startAtTenUtc() {
        clock.startNextDayAtTenUtc();
    }

    @ParameterizedTest
    @CsvSource({"/api/v1/auth/login, 401, 120, network_sign_in, 600, network-busy",
        "/api/v1/auth/register, 400, 150, network_signup, 600, network-busy",
        "/api/v1/auth/register, 200, 60, network_signup_day, 50400, network-day-limit",
        "/api/v1/auth/password-reset, 202, 30, network_reset_day, 50400, network-day-limit",
        "/api/v1/auth/password-reset/confirm, 400, 60, network_reset_confirm, 600, network-busy",
        "/api/v1/me/email, 202, 40, network_email_day, 50400, network-day-limit",
        "/api/v1/me/email/resend, 202, 40, network_email_day, 50400, network-day-limit",
        "/api/v1/shared-decks/k7m2qx9a/reports, 204, 60, network_deck_report, 600, network-busy"})
    void lastAllowedRequestPassesAndTheNextWaitsForTheWindowToEnd(
        String path,
        int countedStatus,
        int most,
        String limit,
        long secondsLeft,
        String problem) throws Exception {
        for (int request = 1; request <= most; request++) {
            assertThat(send(CLASSROOM, path, countedStatus).getStatus()).as("request %d", request)
                .isEqualTo(countedStatus);
        }

        var refused = send(CLASSROOM, path, countedStatus);
        assertThat(refused.getStatus()).isEqualTo(429);
        assertThat(refused.getHeader("Retry-After")).isEqualTo(Long.toString(secondsLeft));
        assertThat(refused.getContentAsString()).contains("\"/problems/" + problem + "\"")
            .doesNotContain("passwordResetHelps");
        assertThat(refusals(limit, "enforce")).isEqualTo(1);

        clock.advance(Duration.ofSeconds(secondsLeft).minusMillis(1));
        var lastRefused = send(CLASSROOM, path, countedStatus);
        assertThat(lastRefused.getStatus()).isEqualTo(429);
        assertThat(lastRefused.getHeader("Retry-After")).isEqualTo("1");
        clock.advance(Duration.ofMillis(1));
        assertThat(send(CLASSROOM, path, countedStatus).getStatus()).isEqualTo(countedStatus);
    }

    @ParameterizedTest
    @CsvSource({"/api/v1/auth/login, 200", "/api/v1/auth/login, 400", "/api/v1/auth/login, 403",
        "/api/v1/auth/login, 409", "/api/v1/auth/login, 429", "/api/v1/auth/login, 500", "/api/v1/auth/login, 503",
        "/api/v1/auth/register, 429", "/api/v1/auth/register, 503", "/api/v1/auth/password-reset, 400",
        "/api/v1/auth/password-reset, 429", "/api/v1/auth/password-reset, 500", "/api/v1/auth/password-reset, 503",
        "/api/v1/auth/password-reset/confirm, 429", "/api/v1/auth/password-reset/confirm, 503", "/api/v1/me/email, 400",
        "/api/v1/me/email, 401", "/api/v1/me/email/resend, 429"})
    void busyWakingAndOtherAnswersNeverCount(String path, int status) throws Exception {
        for (int request = 1; request <= 151; request++) {
            assertThat(send(CLASSROOM, path, status).getHeader("Retry-After")).isNull();
        }
    }

    @Test
    void addingAnEmailAndResendingItsCodeShareOneLimit() throws Exception {
        for (int request = 1; request <= 20; request++) {
            send(CLASSROOM, "/api/v1/me/email", 202);
            send(CLASSROOM, "/api/v1/me/email/resend", 202);
        }

        assertThat(send(CLASSROOM, "/api/v1/me/email", 202).getStatus()).isEqualTo(429);
        assertThat(send(CLASSROOM, "/api/v1/me/email/resend", 202).getStatus()).isEqualTo(429);
        assertThat(send(CLASSROOM, "/api/v1/me/email/confirm", 200).getStatus()).isEqualTo(200);
    }

    @Test
    void networksDoNotShareAcount() throws Exception {
        for (int request = 1; request <= 120; request++) {
            send("2001:db8:1:2::" + request, LOGIN, 401);
        }

        assertThat(send("2001:db8:1:2:ffff::1", LOGIN, 401).getStatus()).isEqualTo(429);
        assertThat(send("2001:db8:1:3::1", LOGIN, 401).getStatus()).isEqualTo(401);
        assertThat(send(CLASSROOM, LOGIN, 401).getStatus()).isEqualTo(401);
    }

    @ParameterizedTest
    @CsvSource({"ana, ana", "ana, ANA", "ana, ' Ana '", "ana@example.com, ' Ana@Example.com '"})
    void oneNameIsRefusedAfterFiveWrongTriesHoweverItIsTyped(String name, String typedAgain) throws Exception {
        for (int request = 1; request <= 5; request++) {
            assertThat(signIn(CLASSROOM, 401, name).getStatus()).as("try %d", request).isEqualTo(401);
        }

        var refused = signIn(CLASSROOM, 401, typedAgain);
        assertThat(refused.getStatus()).isEqualTo(429);
        assertThat(refused.getHeader("Retry-After")).isEqualTo("600");
        assertThat(refused.getContentAsString()).contains("/problems/network-busy");
        assertThat(refusals("network_sign_in_name", "enforce")).isEqualTo(1);
        assertThat(refusals("network_sign_in", "enforce")).isZero();
        assertThat(signIn(CLASSROOM, 401, "ben").getStatus()).as("another name here").isEqualTo(401);
        assertThat(signIn(MOBILE_DATA, 401, name).getStatus()).as("this name elsewhere").isEqualTo(401);

        clock.advance(Duration.ofMinutes(10).minusMillis(1));
        assertThat(signIn(CLASSROOM, 200, name).getStatus()).isEqualTo(429);
        clock.advance(Duration.ofMillis(1));
        assertThat(signIn(CLASSROOM, 200, name).getStatus()).isEqualTo(200);
    }

    @Test
    void nameInTheOtherSpellingThatSpringReadsSharesTheCount() throws Exception {
        for (int request = 1; request <= 5; request++) {
            signIn(CLASSROOM, 401, "ana");
        }
        var otherSpelling = request(CLASSROOM, LOGIN);
        otherSpelling.addParameter("username[]", "ana");

        assertThat(send(otherSpelling, 401).getStatus()).isEqualTo(429);
    }

    @ParameterizedTest
    @ValueSource(ints = {200, 409, 429, 503})
    void onlyWrongTriesCountForAname(int status) throws Exception {
        for (int request = 1; request <= 6; request++) {
            assertThat(signIn(CLASSROOM, status, "ana").getStatus()).isEqualTo(status);
        }
    }

    @Test
    void signInWithTwoNamesOrTextThatIsNoNameCountsOnlyForTheNetwork() throws Exception {
        for (int request = 1; request <= 60; request++) {
            assertThat(signIn(CLASSROOM, 401, "ana", "ben").getStatus()).isEqualTo(401);
            assertThat(signIn(CLASSROOM, 401, "not a name").getStatus()).isEqualTo(401);
        }

        assertThat(signIn(CLASSROOM, 401, "ana", "ben").getStatus()).isEqualTo(429);
        assertThat(refusals("network_sign_in", "enforce")).isEqualTo(1);
    }

    @Test
    void refusalOverBothSignInLimitsIsCountedForTheNetwork() throws Exception {
        for (int request = 1; request <= 115; request++) {
            signIn(CLASSROOM, 401, "made-up-" + request);
        }
        for (int request = 1; request <= 5; request++) {
            signIn(CLASSROOM, 401, "ana");
        }

        assertThat(signIn(CLASSROOM, 401, "ana").getStatus()).isEqualTo(429);

        assertThat(refusals("network_sign_in", "enforce")).isEqualTo(1);
        assertThat(refusals("network_sign_in_name", "enforce")).isZero();
    }

    @Test
    void signupThatUsedBothLimitsWaitsForTheLaterOne() throws Exception {
        for (int request = 1; request <= 90; request++) {
            send(CLASSROOM, REGISTER, 400);
        }
        for (int request = 1; request <= 60; request++) {
            send(CLASSROOM, REGISTER, 200);
        }

        var refused = send(CLASSROOM, REGISTER, 200);

        assertThat(refused.getHeader("Retry-After")).isEqualTo("50400");
        assertThat(refused.getContentAsString()).contains("/problems/network-day-limit");
    }

    @Test
    void failedSignupCountsAsAnAnswerAndNeverAsAnAccount() throws Exception {
        FilterChain failing = (request, response) -> {
            throw new ServletException("synthetic");
        };
        for (int request = 1; request <= 150; request++) {
            assertThatThrownBy(
                () -> filter.doFilter(request(CLASSROOM, REGISTER), new MockHttpServletResponse(), failing))
                .isInstanceOf(ServletException.class);
        }

        send(CLASSROOM, REGISTER, 200);

        assertThat(refusals("network_signup", "enforce")).isEqualTo(1);
        assertThat(refusals("network_signup_day", "enforce")).isZero();
    }

    @Test
    void scaleMultipliesTheLimit() throws Exception {
        filter = filter(Mode.ENFORCE, 4);
        for (int request = 1; request <= 480; request++) {
            assertThat(send(CLASSROOM, LOGIN, 401).getStatus()).isEqualTo(401);
        }

        assertThat(send(CLASSROOM, LOGIN, 401).getStatus()).isEqualTo(429);
    }

    @Test
    void observeRefusesNobodyAndReportsTheLimitOnceAwindow(CapturedOutput output) throws Exception {
        filter = filter(Mode.OBSERVE, 1);
        for (int request = 1; request <= 119; request++) {
            send(CLASSROOM, LOGIN, 401);
        }
        assertThat(output.getAll()).doesNotContain(LIMIT_REACHED);

        for (int request = 120; request <= 125; request++) {
            assertThat(send(CLASSROOM, LOGIN, 401).getStatus()).isEqualTo(401);
        }

        assertThat(output.getAll()).containsOnlyOnce(LIMIT_REACHED).doesNotContain(CLASSROOM);
        assertThat(refusals("network_sign_in", "observe")).as("requests that enforce would refuse").isEqualTo(5);
    }

    @Test
    void offReadsAndCountsNothing(CapturedOutput output) throws Exception {
        filter = filter(Mode.OFF, 1);
        for (int request = 1; request <= 121; request++) {
            assertThat(send(CLASSROOM, LOGIN, 401).getStatus()).isEqualTo(401);
        }
        var request = request(CLASSROOM, LOGIN);
        filter.doFilter(request, new MockHttpServletResponse(), answer(401));

        assertThat(request.getAttribute(AccountOperationLogFilter.NETWORK_ID)).isNull();
        assertThat(metrics.getMeters()).isEmpty();
        assertThat(output.getAll()).doesNotContain(LIMIT_REACHED);
    }

    @Test
    void missingAddressAppliesNoLimit() throws Exception {
        for (int request = 1; request <= 121; request++) {
            var withoutAddress = new MockHttpServletRequest("POST", LOGIN);
            var response = new MockHttpServletResponse();
            filter.doFilter(withoutAddress, response, answer(401));
            assertThat(response.getStatus()).isEqualTo(401);
        }
    }

    private NetworkLimitFilter filter(Mode mode, int scale) {
        var settings = new NetworkLimitSettings(mode, scale, HEADER);
        return new NetworkLimitFilter(
            settings,
            new ClientNetwork(settings, clock),
            new NetworkAttempts(clock),
            clock,
            metrics,
            JsonMapper.builder().build());
    }

    private MockHttpServletResponse send(String address, String path, int status) throws Exception {
        return send(request(address, path), status);
    }

    private MockHttpServletResponse send(MockHttpServletRequest request, int status) throws Exception {
        var response = new MockHttpServletResponse();
        filter.doFilter(request, response, answer(status));
        return response;
    }

    private MockHttpServletResponse signIn(String address, int status, String... names) throws Exception {
        var request = request(address, LOGIN);
        request.addParameter("username", names);
        return send(request, status);
    }

    private static FilterChain answer(int status) {
        return (request, response) -> ((HttpServletResponse) response).setStatus(status);
    }

    private static MockHttpServletRequest request(String address, String path) {
        var request = new MockHttpServletRequest("POST", path);
        request.addHeader(HEADER, address);
        return request;
    }

    private double refusals(String limit, String mode) {
        Counter counter = metrics.find("revue.network.limit").tags("limit", limit, "mode", mode).counter();
        return counter == null ? 0 : counter.count();
    }
}
