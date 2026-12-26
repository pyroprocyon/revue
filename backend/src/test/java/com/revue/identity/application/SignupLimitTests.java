package com.revue.identity.application;

import static com.revue.identity.AccountFixtures.PASSWORD;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountBrowser;
import com.revue.identity.domain.PasswordHash;
import com.revue.identity.domain.Username;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.AfterEach;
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
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(properties = "revue.content.publish=false")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class SignupLimitTests {
    private static final int ROOM_FOR_OTHER_TESTS = 1_000_000;

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private TransactionTemplate transactions;
    @Autowired
    private RegistrationCommit registration;
    @MockitoSpyBean
    private PasswordHasher hasher;

    @AfterEach
    void openSignupAgain() {
        jdbc.update("delete from signup_settings");
        jdbc.update("insert into signup_settings (account_cap, paused) values (?, false)", ROOM_FOR_OTHER_TESTS);
    }

    @Test
    void twoSignupsAtTheSameMomentCannotBothTakeTheLastPlace() throws Exception {
        leavePlaces(1);
        final int accountsBefore = accounts();
        try (var students = Executors.newFixedThreadPool(2)) {
            List<Future<AccountProblem.Kind>> signups = transactions.execute(_ -> {
                jdbc.queryForMap("select * from signup_settings for update");
                var started = List
                    .of(students.submit(this::refusalOfNewAccount), students.submit(this::refusalOfNewAccount));
                await().atMost(Duration.ofSeconds(10)).until(() -> sessionsWaitingForTheSettings() == 2);
                return started;
            });

            assertThat(Arrays.asList(signups.getFirst().get(), signups.getLast().get()))
                .containsExactlyInAnyOrder(null, AccountProblem.Kind.SIGNUP_FULL);
        }
        assertThat(accounts()).isEqualTo(accountsBefore + 1);
    }

    @Test
    void fullRevueRefusesSignupUntilTheCapIsRaised(CapturedOutput output) throws Exception {
        var browser = invitedBrowser();
        leavePlaces(0);

        assertRefused(browser.send(AccountBrowser.signup(name(), PASSWORD)).getResponse());

        assertThat(pageSaysPaused()).isTrue();
        verify(hasher, never()).encode(anyString());
        assertThat(StructuredEvents.named(output, "auth.register")).singleElement().satisfies(event -> {
            assertThat(event.at("/event/outcome").asString()).isEqualTo("rejected");
            assertThat(event.at("/event/reason").asString()).isEqualTo("signup_full");
        });

        leavePlaces(1);
        assertThat(pageSaysPaused()).isFalse();
        assertThat(browser.send(AccountBrowser.signup(name(), PASSWORD)).getResponse().getStatus()).isEqualTo(200);
        assertThat(pageSaysPaused()).isTrue();
    }

    @Test
    void pauseStopsOnlyNewAccounts(CapturedOutput output) throws Exception {
        String learner = name();
        assertThat(invitedBrowser().send(AccountBrowser.signup(learner, PASSWORD)).getResponse().getStatus())
            .isEqualTo(200);
        var newcomer = invitedBrowser();
        jdbc.update("update signup_settings set paused = true");

        assertRefused(newcomer.send(AccountBrowser.signup(name(), PASSWORD)).getResponse());
        assertThat(pageSaysPaused()).isTrue();
        assertThat(StructuredEvents.named(output, "auth.register").getLast().at("/event/reason").asString())
            .isEqualTo("signup_paused");

        var phone = new AccountBrowser(mvc);
        phone.csrf();
        assertThat(phone.send(AccountBrowser.login(learner, PASSWORD)).getResponse().getStatus()).isEqualTo(200);
        assertThat(phone.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(200);
        assertThat(new AccountBrowser(mvc).send(get("/api/v1/public-sets")).getResponse().getStatus()).isEqualTo(200);

        jdbc.update("update signup_settings set paused = false");
        assertThat(newcomer.send(AccountBrowser.signup(name(), PASSWORD)).getResponse().getStatus()).isEqualTo(200);
    }

    @Test
    void lastPlaceThatGoesWhileThePasswordIsHashedGetsTheSameAnswer() throws Exception {
        var browser = invitedBrowser();
        String late = name();
        doAnswer(invocation -> {
            leavePlaces(0);
            return invocation.callRealMethod();
        }).when(hasher).encode(anyString());
        try {
            assertRefused(browser.send(AccountBrowser.signup(late, PASSWORD)).getResponse());
        } finally {
            reset(hasher);
        }
        assertThat(jdbc.queryForObject("select count(*) from users where username = ?", Integer.class, late)).isZero();
    }

    @Test
    void accountWaitingForDeletionHoldsItsPlaceUntilItIsErased() {
        var leaving = registration.registerUsername(newAccount()).accountId();
        jdbc.update(
            "update users set deletion_request_id = ?, deletion_requested_at = now(), "
                + "purge_after = now() + interval '7 days' where id = ?",
            UUID.randomUUID(),
            leaving);
        leavePlaces(0);
        assertThat(refusalOfNewAccount()).isEqualTo(AccountProblem.Kind.SIGNUP_FULL);

        jdbc.update("delete from users where id = ?", leaving);

        assertThat(refusalOfNewAccount()).isNull();
    }

    @Test
    void missingSettingsPauseSignup(CapturedOutput output) throws Exception {
        jdbc.update("delete from signup_settings");

        assertThat(refusalOfNewAccount()).isEqualTo(AccountProblem.Kind.SIGNUP_PAUSED);
        assertThat(pageSaysPaused()).isTrue();
        assertThat(StructuredEvents.named(output, "signup.settings_missing")).isNotEmpty();
    }

    private void leavePlaces(int places) {
        jdbc.update("update signup_settings set account_cap = (select count(*) from users) + ?", places);
    }

    private int accounts() {
        return jdbc.queryForObject("select count(*) from users", Integer.class);
    }

    private int sessionsWaitingForTheSettings() {
        return jdbc.queryForObject(
            "select count(*) from pg_stat_activity where datname = current_database() "
                + "and wait_event_type = 'Lock' and query like '%signup_settings for update%'",
            Integer.class);
    }

    private AccountProblem.Kind refusalOfNewAccount() {
        try {
            registration.registerUsername(newAccount());
            return null;
        } catch (AccountProblem problem) {
            return problem.kind();
        }
    }

    private static RegistrationCommit.UsernameRegistration newAccount() {
        return new RegistrationCommit.UsernameRegistration(new Username(name()), new PasswordHash("{test}hash"), null);
    }

    private static String name() {
        return UUID.randomUUID().toString().replace("-", "");
    }

    private AccountBrowser invitedBrowser() throws Exception {
        var browser = new AccountBrowser(mvc);
        browser.invite();
        return browser;
    }

    private boolean pageSaysPaused() throws Exception {
        String answer = new AccountBrowser(mvc).send(get("/api/v1/auth/signup")).getResponse().getContentAsString();
        assertThat(answer).isIn("{\"paused\":true}", "{\"paused\":false}");
        return answer.contains("true");
    }

    private static void assertRefused(MockHttpServletResponse answer) throws Exception {
        assertThat(answer.getStatus()).isEqualTo(503);
        assertThat(answer.getContentAsString()).contains("/problems/signup-paused");
        assertThat(answer.getHeader("Retry-After")).isNull();
    }
}
