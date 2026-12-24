package com.revue.identity.application;

import static com.revue.identity.AccountFixtures.PASSWORD;
import static com.revue.identity.EmailLearner.json;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountBrowser;
import com.revue.identity.FakeTurnstile;
import com.revue.identity.FakeTurnstile.Reply;
import com.zaxxer.hikari.HikariDataSource;
import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.DynamicPropertyRegistrar;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;

/** Create account with the check turned on. The other account tests run with it off. */
@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(properties = {"revue.content.publish=false", "REVUE_SIGNUP_CHECK=on",
    "REVUE_TURNSTILE_SITE_KEY=" + FakeTurnstile.SITE_KEY, "REVUE_TURNSTILE_SECRET_KEY=" + FakeTurnstile.SECRET_KEY})
@AutoConfigureMockMvc
@Import({TestcontainersConfiguration.class, SignupCheckHttpTests.Cloudflare.class})
class SignupCheckHttpTests {
    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private FakeTurnstile cloudflare;
    @Autowired
    private HikariDataSource pool;
    @MockitoSpyBean
    private PasswordHasher hasher;

    private final String name = "ana-" + UUID.randomUUID().toString().substring(0, 12);
    private AccountBrowser browser;

    @BeforeEach
    void openCreateAccount() throws Exception {
        cloudflare.forgetRequests();
        browser = new AccountBrowser(mvc);
        browser.invite();
        clearInvocations(hasher);
    }

    @Test
    void formTokenCarriesThePublicKeyAndGoodTokenCreatesTheAccount() throws Exception {
        var form = json(browser.csrf().getResponse());
        assertThat(form.get("signupCheckKey").asString()).isEqualTo(FakeTurnstile.SITE_KEY);

        assertThat(signUp(FakeTurnstile.TOKEN).getStatus()).isEqualTo(200);

        assertThat(accounts()).isOne();
        assertThat(cloudflare.requests()).singleElement()
            .satisfies(request -> assertThat(request).containsEntry("response", FakeTurnstile.TOKEN));
    }

    @ParameterizedTest
    @CsvSource({"invalid-input-response, 400, refused, rejected", "timeout-or-duplicate, 400, expired, rejected",
        "invalid-input-secret, 503, unavailable, failure"})
    void refusedTokenCreatesNothing(String code, int status, String problem, String outcome, CapturedOutput output)
        throws Exception {
        cloudflare.replyNext(FakeTurnstile.refused(200, code));

        var answer = signUp(FakeTurnstile.TOKEN);

        assertThat(answer.getStatus()).isEqualTo(status);
        assertThat(json(answer).get("type").asString()).isEqualTo("/problems/signup-check-" + problem);
        assertNothingCreated();
        assertThat(StructuredEvents.named(output, "auth.signup_check")).singleElement().satisfies(event -> {
            assertThat(event.at("/event/outcome").asString()).isEqualTo(outcome);
            assertThat(event.at("/event/reason").asString()).isEqualTo(code);
        });
        assertThat(StructuredEvents.named(output, "auth.register")).singleElement().satisfies(event -> {
            assertThat(event.at("/event/outcome").asString()).isEqualTo(outcome);
            assertThat(event.at("/event/reason").asString()).isEqualTo("signup_check_" + problem);
        });
        assertThat(output.getAll()).doesNotContain(FakeTurnstile.TOKEN, FakeTurnstile.SECRET_KEY);
    }

    @Test
    void noAnswerFromCloudflareCreatesNothing(CapturedOutput output) throws Exception {
        var noAnswer = FakeTurnstile.refused(200, "internal-error");
        cloudflare.replyNext(noAnswer, noAnswer);

        var answer = signUp(FakeTurnstile.TOKEN);

        assertThat(answer.getStatus()).isEqualTo(503);
        assertThat(json(answer).get("type").asString()).isEqualTo("/problems/signup-check-unavailable");
        assertNothingCreated();
        assertThat(StructuredEvents.named(output, "auth.signup_check")).singleElement()
            .satisfies(event -> assertThat(event.at("/event/outcome").asString()).isEqualTo("unknown"));
        assertThat(StructuredEvents.named(output, "auth.register")).singleElement()
            .satisfies(event -> assertThat(event.at("/event/outcome").asString()).isEqualTo("failure"));
    }

    @Test
    void missingBlankOrHugeTokenIsRefusedWithoutAskingCloudflare() throws Exception {
        assertRefusedLocally(browser.send(AccountBrowser.signup(name, PASSWORD)).getResponse());
        assertRefusedLocally(signUp(" "));
        assertRefusedLocally(signUp("x".repeat(2049)));

        assertThat(cloudflare.requests()).isEmpty();
        assertNothingCreated();
    }

    private static void assertRefusedLocally(MockHttpServletResponse answer) {
        assertThat(answer.getStatus()).isEqualTo(400);
        assertThat(json(answer).get("type").asString()).isEqualTo("/problems/signup-check-refused");
    }

    @Test
    void passwordThatBreaksTheRulesIsRefusedBeforeTheTokenIsSpent() throws Exception {
        var answer = browser
            .send(AccountBrowser.signup(name, "12345678").param("signupCheckToken", FakeTurnstile.TOKEN))
            .getResponse();

        assertThat(answer.getStatus()).isEqualTo(400);
        assertThat(cloudflare.requests()).isEmpty();
    }

    @Test
    void pausedSignupIsRefusedBeforeTheTokenIsSpent() throws Exception {
        jdbc.update("update signup_settings set paused = true");
        try {
            assertThat(json(signUp(FakeTurnstile.TOKEN)).get("type").asString()).isEqualTo("/problems/signup-paused");
        } finally {
            jdbc.update("update signup_settings set paused = false");
        }
        assertThat(cloudflare.requests()).isEmpty();
        assertNothingCreated();
    }

    @Test
    void slowAnswersHoldNoDatabaseConnectionAndLimitTheChecksAtOnce() throws Exception {
        var release = new CountDownLatch(1);
        Reply slow = exchange -> {
            try {
                release.await();
            } catch (InterruptedException _) {
                Thread.currentThread().interrupt();
            }
            FakeTurnstile.refused(200, "invalid-input-response").send(exchange);
        };
        cloudflare.replyNext(Collections.nCopies(10, slow).toArray(Reply[]::new));
        var waiting = new ArrayList<Future<MockHttpServletResponse>>();
        try (var students = Executors.newVirtualThreadPerTaskExecutor()) {
            for (int student = 0; student < 5; student++) {
                var other = new AccountBrowser(mvc);
                other.invite();
                waiting.add(students.submit(() -> signUp(other, FakeTurnstile.TOKEN)));
            }
            try {
                await().atMost(Duration.ofSeconds(2)).until(() -> cloudflare.requests().size() >= 5);
                assertThat(pool.getHikariPoolMXBean().getActiveConnections()).isZero();

                var sixth = signUp(FakeTurnstile.TOKEN);

                assertThat(sixth.getStatus()).isEqualTo(429);
                assertThat(sixth.getHeader("Retry-After")).isEqualTo("1");
            } finally {
                release.countDown();
            }
            for (var answer : waiting) {
                assertThat(answer.get().getStatus()).isEqualTo(400);
            }
        }
        assertNothingCreated();
        cloudflare.forgetRequests();
        assertThat(signUp(FakeTurnstile.TOKEN).getStatus()).isEqualTo(200);
    }

    @Test
    void signInNeverAsksCloudflare() throws Exception {
        assertThat(signUp(FakeTurnstile.TOKEN).getStatus()).isEqualTo(200);
        cloudflare.forgetRequests();
        var phone = new AccountBrowser(mvc);
        phone.csrf();

        assertThat(phone.send(AccountBrowser.login(name, PASSWORD)).getResponse().getStatus()).isEqualTo(200);
        assertThat(cloudflare.requests()).isEmpty();
    }

    private MockHttpServletResponse signUp(String token) throws Exception {
        return signUp(browser, token);
    }

    private MockHttpServletResponse signUp(AccountBrowser from, String token) throws Exception {
        return from.send(AccountBrowser.signup(name, PASSWORD).param("signupCheckToken", token)).getResponse();
    }

    private void assertNothingCreated() {
        verify(hasher, never()).encode(anyString());
        assertThat(accounts()).isZero();
    }

    private Integer accounts() {
        return jdbc.queryForObject("select count(*) from users where username = ?", Integer.class, name);
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class Cloudflare {
        @Bean
        FakeTurnstile fakeTurnstile() throws IOException {
            return new FakeTurnstile();
        }

        @Bean
        DynamicPropertyRegistrar turnstileAddress(FakeTurnstile fake) {
            return registry -> registry.add("revue.signup-check.verify-url", fake::address);
        }
    }
}
