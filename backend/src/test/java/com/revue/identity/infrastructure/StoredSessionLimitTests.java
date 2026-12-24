package com.revue.identity.infrastructure;

import static com.revue.identity.AccountBrowser.login;
import static com.revue.identity.AccountBrowser.signup;
import static com.revue.identity.AccountFixtures.PASSWORD;
import static com.revue.identity.infrastructure.StoredSessionLimit.SESSIONS_PER_ACCOUNT;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountBrowser;
import java.time.Duration;
import java.util.UUID;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(properties = "revue.content.publish=false")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class StoredSessionLimitTests {
    private static final String NEW_PASSWORD = "sampaguita garland";

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;

    @BeforeEach
    void startWithoutSessions() {
        jdbc.update("delete from spring_session");
    }

    @Test
    void signInPastTheLimitEndsOnlyTheLeastRecentlyUsedSession(CapturedOutput output) throws Exception {
        String name = username();
        final AccountBrowser phoneUsedDaily = signedUp(name);
        final AccountBrowser tabletLeftInDrawer = signedIn(name, PASSWORD);
        final AccountBrowser someoneElse = signedUp(username());
        signInUntilFull(name);
        lastUsed(phoneUsedDaily, Duration.ofMinutes(1));
        lastUsed(tabletLeftInDrawer, Duration.ofDays(20));
        lastUsed(someoneElse, Duration.ofDays(25));
        assertThat(StructuredEvents.named(output, "auth.session_limit")).isEmpty();

        AccountBrowser laptop = signedIn(name, PASSWORD);

        assertThat(status(tabletLeftInDrawer, get("/api/v1/me"))).isEqualTo(401);
        assertThat(status(phoneUsedDaily, get("/api/v1/me"))).isEqualTo(200);
        assertThat(status(laptop, get("/api/v1/me"))).isEqualTo(200);
        assertThat(status(someoneElse, get("/api/v1/me"))).isEqualTo(200);
        assertThat(storedSessions(name)).isEqualTo(SESSIONS_PER_ACCOUNT);
        assertThat(StructuredEvents.named(output, "auth.session_limit")).singleElement().satisfies(event -> {
            assertThat(event.at("/event/outcome").asString()).isEqualTo("success");
            assertThat(event.at("/entity/id").asString()).isEqualTo(accountId(name));
            assertThat(event.at("/session/ended").asInt()).isEqualTo(1);
        });
        assertThat(output.getOut()).doesNotContain(tabletLeftInDrawer.sessionId(), laptop.sessionId());
    }

    @Test
    void newSignInStaysWhenEveryOtherSessionLooksNewer() throws Exception {
        String name = username();
        signedUp(name);
        signInUntilFull(name);
        jdbc.update("update spring_session set last_access_time = last_access_time + 60000");

        AccountBrowser laptop = signedIn(name, PASSWORD);

        assertThat(status(laptop, get("/api/v1/me"))).isEqualTo(200);
        assertThat(storedSessions(name)).isEqualTo(SESSIONS_PER_ACCOUNT);
    }

    @Test
    void sessionsFromBeforePasswordChangeCountTowardTheLimit() throws Exception {
        String name = username();
        AccountBrowser phone = signedUp(name);
        signInUntilFull(name);
        phone.csrf();
        forgetSignInAttempts();
        assertThat(status(phone, changePassword())).isEqualTo(204);

        AccountBrowser laptop = signedIn(name, NEW_PASSWORD);

        assertThat(jdbc.queryForObject("select count(*) from spring_session", Integer.class))
            .isEqualTo(SESSIONS_PER_ACCOUNT);
        assertThat(status(phone, get("/api/v1/me"))).isEqualTo(200);
        assertThat(status(laptop, get("/api/v1/me"))).isEqualTo(200);
    }

    @Test
    void failedRemovalKeepsTheLearnerSignedInAndTheNextSignInRetries(CapturedOutput output) throws Exception {
        String name = username();
        signedUp(name);
        signInUntilFull(name);
        jdbc.execute("""
            create function refuse_session_removal() returns trigger language plpgsql as
            $$ begin raise exception 'removal refused'; end $$
            """);
        jdbc.execute(
            "create trigger refuse_session_removal before delete on spring_session "
                + "for each row execute function refuse_session_removal()");
        AccountBrowser laptop;
        try {
            laptop = signedIn(name, PASSWORD);
        } finally {
            jdbc.execute("drop trigger refuse_session_removal on spring_session");
            jdbc.execute("drop function refuse_session_removal()");
        }

        assertThat(status(laptop, get("/api/v1/me"))).isEqualTo(200);
        assertThat(storedSessions(name)).isEqualTo(SESSIONS_PER_ACCOUNT + 1);
        assertThat(StructuredEvents.named(output, "auth.session_limit")).singleElement().satisfies(event -> {
            assertThat(event.at("/event/outcome").asString()).isEqualTo("failure");
            assertThat(event.at("/error/cause_type").asString()).isEqualTo("PSQLException");
            assertThat(event.at("/entity/id").asString()).isEqualTo(accountId(name));
        });

        signedIn(name, PASSWORD);

        assertThat(storedSessions(name)).isEqualTo(SESSIONS_PER_ACCOUNT);
    }

    private void signInUntilFull(String name) throws Exception {
        for (int stored = storedSessions(name); stored < SESSIONS_PER_ACCOUNT; stored++) {
            signedIn(name, PASSWORD);
        }
        assertThat(storedSessions(name)).isEqualTo(SESSIONS_PER_ACCOUNT);
    }

    private AccountBrowser signedUp(String name) throws Exception {
        var browser = new AccountBrowser(mvc);
        browser.invite();
        assertThat(status(browser, signup(name, PASSWORD))).isEqualTo(200);
        return browser;
    }

    private AccountBrowser signedIn(String name, String password) throws Exception {
        forgetSignInAttempts();
        var browser = new AccountBrowser(mvc);
        browser.csrf();
        assertThat(status(browser, login(name, password))).isEqualTo(200);
        return browser;
    }

    /** One name has only ten tries a minute, and each test needs more. */
    private void forgetSignInAttempts() {
        jdbc.update("delete from authentication_attempts");
    }

    private void lastUsed(AccountBrowser browser, Duration ago) {
        jdbc.update(
            "update spring_session set last_access_time = last_access_time - ? where session_id = ?",
            ago.toMillis(),
            browser.sessionId());
    }

    private int storedSessions(String name) {
        return jdbc.queryForObject(
            "select count(*) from spring_session where principal_name = ?",
            Integer.class,
            accountId(name));
    }

    private String accountId(String name) {
        return jdbc.queryForObject("select id::text from users where username = ?", String.class, name);
    }

    private static MockHttpServletRequestBuilder changePassword() {
        return post("/api/v1/me/password").contentType("application/x-www-form-urlencoded")
            .param("currentPassword", PASSWORD)
            .param("newPassword", NEW_PASSWORD);
    }

    private static int status(AccountBrowser browser, MockHttpServletRequestBuilder request) throws Exception {
        return browser.send(request).getResponse().getStatus();
    }

    private static String username() {
        return "limit_" + UUID.randomUUID().toString().substring(0, 8);
    }
}
