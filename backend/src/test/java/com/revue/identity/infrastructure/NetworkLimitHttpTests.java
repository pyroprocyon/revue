package com.revue.identity.infrastructure;

import static com.revue.identity.AccountFixtures.PASSWORD;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountBrowser;
import com.revue.identity.EmailLearner;
import com.revue.identity.EmailTestConfiguration;
import com.revue.identity.EmailTestConfiguration.AdjustableClock;
import com.revue.identity.FakeResend;
import com.revue.identity.LockedOutBrowser;
import com.zaxxer.hikari.HikariDataSource;
import java.sql.Connection;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.scheduling.config.FixedRateTask;
import org.springframework.scheduling.config.ScheduledTask;
import org.springframework.scheduling.config.ScheduledTaskHolder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(properties = "revue.content.publish=false")
@ActiveProfiles("prod")
@AutoConfigureMockMvc
@Import({TestcontainersConfiguration.class, EmailTestConfiguration.class})
class NetworkLimitHttpTests {
    private static final String CLASSROOM = "203.0.113.7";
    private static final String MOBILE_DATA = "198.51.100.23";
    private static final int RESETS_A_DAY = 30;
    private static final String NEW_PASSWORD = "sampaguita garland";
    private static final int WRONG_SIGN_INS_FOR_ONE_NAME = 5;

    @Autowired
    private MockMvc mvc;
    @Autowired
    private AdjustableClock clock;
    @Autowired
    private FakeResend resend;
    @Autowired
    private HikariDataSource pool;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private List<ScheduledTaskHolder> scheduledTaskHolders;

    private LockedOutBrowser guest;

    @BeforeEach
    void startAnewDay() throws Exception {
        clock.startNextDayAtTenUtc();
        guest = new LockedOutBrowser(mvc);
    }

    @Test
    void knownAndUnknownNamesGetTheSameAnswersBelowAndAtTheLimit(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = ana.address("home");
        ana.propose(address);
        assertThat(ana.confirm(resend.awaitEmail(address, 1).code()).getStatus()).isEqualTo(200);

        assertThat(seen(askForCode(CLASSROOM, ana.name))).startsWith("202 ")
            .isEqualTo(seen(askForCode(CLASSROOM, "nobody-has-this")));
        for (int request = 3; request <= RESETS_A_DAY; request++) {
            assertThat(askForCode(CLASSROOM, "made-up-" + request).getStatus()).isEqualTo(202);
        }
        var refused = askForCode(CLASSROOM, ana.name);

        assertThat(refused.getStatus()).isEqualTo(429);
        assertThat(refused.getContentType()).isEqualTo("application/problem+json");
        assertThat(EmailLearner.json(refused).get("type").asString()).isEqualTo("/problems/network-day-limit");
        assertThat(refused.getHeader("Retry-After")).isEqualTo("50400");
        assertThat(refused.getHeader("Cache-Control")).contains("no-store");
        assertThat(seen(refused)).isEqualTo(seen(askForCode(CLASSROOM, "nobody-has-this")));
        assertThat(askForCode(MOBILE_DATA, ana.name).getStatus()).isEqualTo(202);
        assertRefusalsAreLoggedWithoutTheAddress(output);

        clock.startNextDayAtTenUtc();
        assertThat(askForCode(CLASSROOM, ana.name).getStatus()).isEqualTo(202);
    }

    private static void assertRefusalsAreLoggedWithoutTheAddress(CapturedOutput output) {
        var requests = StructuredEvents.named(output, "account.password_reset_request");
        var accepted = requests.stream().filter(event -> "success".equals(event.at("/event/outcome").asString()));
        assertThat(accepted).hasSize(RESETS_A_DAY + 1)
            .allSatisfy(event -> assertThat(event.at("/network").isMissingNode()).isTrue());
        var refused = requests.stream()
            .filter(event -> "network_reset_day".equals(event.at("/event/reason").asString()))
            .toList();
        assertThat(refused).hasSize(2);
        String networkId = refused.getFirst().at("/network/id").asString();
        assertThat(networkId).matches("[0-9a-f]{12}");
        assertThat(StructuredEvents.named(output, "auth.network_limit_reached")).singleElement().satisfies(event -> {
            assertThat(event.at("/network/id").asString()).isEqualTo(networkId);
            assertThat(event.at("/limit/name").asString()).isEqualTo("network_reset_day");
            assertThat(event.at("/limit/most").asInt()).isEqualTo(RESETS_A_DAY);
            assertThat(event.at("/limit/window_end").asString()).endsWith("T00:00:00Z");
            assertThat(event.at("/limit/mode").asString()).isEqualTo("enforce");
            assertThat(event.at("/operation").isMissingNode()).as("no operation ID joins it to a request").isTrue();
        });
        assertThat(output.getAll()).doesNotContain(CLASSROOM, MOBILE_DATA);
    }

    @Test
    void knownAndUnknownNamesAreRefusedAlikeAfterFiveWrongSignIns(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        for (String name : List.of(ana.name, "nobody-has-this")) {
            useUpWrongSignIns(CLASSROOM, name);
        }

        var refused = signIn(CLASSROOM, ana.name, PASSWORD);

        assertThat(refused.getStatus()).isEqualTo(429);
        assertThat(EmailLearner.json(refused).get("type").asString()).isEqualTo("/problems/network-busy");
        assertThat(EmailLearner.json(refused).get("passwordResetHelps").asBoolean()).isTrue();
        assertThat(refused.getContentAsString()).doesNotContain("another connection");
        assertThat(seen(refused)).isEqualTo(seen(signIn(CLASSROOM, "nobody-has-this", PASSWORD)));
        assertThat(StructuredEvents.named(output, "auth.login")).last()
            .satisfies(event -> assertThat(event.at("/event/reason").asString()).isEqualTo("network_sign_in_name"));
        assertThat(StructuredEvents.named(output, "auth.network_limit_reached")).hasSize(2)
            .allSatisfy(event -> assertThat(event.at("/limit/name").asString()).isEqualTo("network_sign_in_name"));
        assertThat(output.getAll()).doesNotContain(ana.name, "nobody-has-this", CLASSROOM);

        jdbc.update("delete from authentication_attempts");
        assertThat(signIn(MOBILE_DATA, ana.name, PASSWORD).getStatus()).isEqualTo(200);
    }

    @Test
    void resetLetsTheLearnerSignInAtOnceWithEitherNameAndOnlyThere() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = ana.address("home");
        ana.propose(address);
        assertThat(ana.confirm(resend.awaitEmail(address, 1).code()).getStatus()).isEqualTo(200);
        String otherLearner = "nobody-has-this";
        for (String name : List.of(ana.name, address, otherLearner)) {
            useUpWrongSignIns(CLASSROOM, name);
            assertThat(signIn(CLASSROOM, name, PASSWORD).getStatus()).isEqualTo(429);
        }
        jdbc.update("delete from authentication_attempts");
        useUpWrongSignIns(MOBILE_DATA, ana.name);

        jdbc.update("delete from authentication_attempts");
        var wrongCode = confirmReset(ana.name, "00000000");
        assertThat(wrongCode.getStatus()).isEqualTo(400);
        assertThat(signIn(CLASSROOM, ana.name, PASSWORD).getStatus()).isEqualTo(429);

        assertThat(askForCode(CLASSROOM, ana.name).getStatus()).isEqualTo(202);
        assertThat(confirmReset(ana.name, resend.awaitEmail(address, 2).code()).getStatus()).isEqualTo(204);

        jdbc.update("delete from authentication_attempts");
        assertThat(signIn(CLASSROOM, otherLearner, NEW_PASSWORD).getStatus()).isEqualTo(429);
        assertThat(signIn(MOBILE_DATA, ana.name, NEW_PASSWORD).getStatus()).isEqualTo(429);
        assertThat(signIn(CLASSROOM, ana.name, NEW_PASSWORD).getStatus()).isEqualTo(200);
        guest = new LockedOutBrowser(mvc);
        assertThat(signIn(CLASSROOM, address, NEW_PASSWORD).getStatus()).isEqualTo(200);
    }

    @Test
    void refusedRequestNeedsNoDatabaseConnectionAndNoSession() throws Exception {
        for (int request = 1; request <= RESETS_A_DAY; request++) {
            askForCode(CLASSROOM, "made-up-" + request);
        }
        var signedIn = EmailLearner.signedUp(mvc);
        var held = new ArrayList<Connection>();
        try {
            for (int connection = 0; connection < pool.getMaximumPoolSize(); connection++) {
                held.add(pool.getConnection());
            }

            var refused = signedIn.send(resetRequestWithMadeUpForwardedAddress(CLASSROOM, signedIn.name));

            assertThat(refused.getStatus()).isEqualTo(429);
            assertThat(refused.getCookies()).isEmpty();
        } finally {
            for (var connection : held) {
                connection.close();
            }
        }
    }

    @Test
    void wrongSignInNamesItsNetworkInTheLogAndRightOneDoesNot(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);

        var wrong = signIn(CLASSROOM, ana.name, "incorrect");
        var right = signIn(CLASSROOM, ana.name, PASSWORD);

        assertThat(wrong.getStatus()).isEqualTo(401);
        assertThat(right.getStatus()).isEqualTo(200);
        assertThat(StructuredEvents.named(output, "auth.login")).satisfiesExactly(
            event -> assertThat(event.at("/network/id").asString()).matches("[0-9a-f]{12}"),
            event -> assertThat(event.at("/network").isMissingNode()).isTrue());
    }

    @Test
    void signInThatNamesAnAccountWaitingForDeletionNeverNamesItsNetwork(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        assertThat(ana.requestDeletion().getStatus()).isLessThan(300);

        var answer = signIn(CLASSROOM, ana.name, PASSWORD);

        assertThat(answer.getStatus()).isEqualTo(409);
        assertThat(StructuredEvents.named(output, "account.deletion_recovery_opened")).singleElement()
            .satisfies(event -> assertThat(event.at("/account/id").asString()).isNotEmpty());
        assertThat(StructuredEvents.named(output, "auth.login")).singleElement()
            .satisfies(event -> assertThat(event.at("/network").isMissingNode()).isTrue());
    }

    @Test
    void refusedResetCodeNeverNamesItsNetwork(CapturedOutput output) throws Exception {
        var wrongCode = post("/api/v1/auth/password-reset/confirm").contentType("application/x-www-form-urlencoded")
            .param("name", "nobody-has-this")
            .param("code", "12345678")
            .param("newPassword", "sampaguita garland")
            .header("CF-Connecting-IP", CLASSROOM);

        assertThat(guest.send(wrongCode).getStatus()).isEqualTo(400);

        assertThat(StructuredEvents.named(output, "account.password_reset_confirm")).singleElement()
            .satisfies(event -> assertThat(event.at("/network").isMissingNode()).isTrue());
    }

    @Test
    void endedWindowsAreRemovedEveryHour() {
        var hourlyTasks = scheduledTaskHolders.stream()
            .flatMap(holder -> holder.getScheduledTasks().stream())
            .map(ScheduledTask::getTask)
            .filter(FixedRateTask.class::isInstance)
            .map(FixedRateTask.class::cast)
            .filter(task -> task.toString().contains(NetworkAttempts.class.getName()));

        assertThat(hourlyTasks).singleElement()
            .satisfies(task -> assertThat(task.getIntervalDuration()).isEqualTo(Duration.ofHours(1)));
    }

    private static MockHttpServletRequestBuilder resetRequestWithMadeUpForwardedAddress(String address, String name) {
        String madeUp = "192.0.2." + Math.floorMod(name.hashCode(), 250);
        return post("/api/v1/auth/password-reset").contentType("application/x-www-form-urlencoded")
            .param("name", name)
            .header("CF-Connecting-IP", address)
            .header("X-Forwarded-For", madeUp)
            .header("Forwarded", "for=" + madeUp);
    }

    private MockHttpServletResponse confirmReset(String name, String code) throws Exception {
        return guest.send(
            post("/api/v1/auth/password-reset/confirm").contentType("application/x-www-form-urlencoded")
                .param("name", name)
                .param("code", code)
                .param("newPassword", NEW_PASSWORD)
                .header("CF-Connecting-IP", CLASSROOM));
    }

    private void useUpWrongSignIns(String address, String name) throws Exception {
        for (int request = 1; request <= WRONG_SIGN_INS_FOR_ONE_NAME; request++) {
            assertThat(signIn(address, name, "incorrect").getStatus()).as("try %d", request).isEqualTo(401);
        }
    }

    private MockHttpServletResponse signIn(String address, String name, String password) throws Exception {
        return guest.send(AccountBrowser.login(name, password).header("CF-Connecting-IP", address));
    }

    private MockHttpServletResponse askForCode(String address, String name) throws Exception {
        return guest.send(resetRequestWithMadeUpForwardedAddress(address, name));
    }

    private static String seen(MockHttpServletResponse response) throws Exception {
        return response.getStatus() + " " + response.getHeader("Retry-After") + " " + response.getContentAsString();
    }
}
