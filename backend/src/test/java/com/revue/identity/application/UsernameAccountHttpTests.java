package com.revue.identity.application;

import static com.revue.identity.AccountBrowser.login;
import static com.revue.identity.AccountBrowser.signup;
import static com.revue.identity.AccountFixtures.PASSWORD;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountBrowser;
import com.revue.identity.AccountFixtures;
import com.zaxxer.hikari.HikariDataSource;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.servlet.http.Cookie;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.postgresql.util.PSQLException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(properties = "revue.content.publish=false")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class UsernameAccountHttpTests {
    private static final String LINE_VERSION = "signupConsentVersion";
    private static final String NOTICE_VERSION = "privacyNoticeVersion";

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @MockitoSpyBean
    AccountQueries accounts;
    @MockitoSpyBean
    PasswordHasher hasher;
    @MockitoSpyBean
    AccountSession session;
    @MockitoSpyBean
    SignupInvites invites;
    @Autowired
    AuthenticationAdmission admission;
    @Autowired
    HikariDataSource pool;
    @Autowired
    MeterRegistry metrics;
    @Autowired
    OperatorPasswordReset passwordReset;

    @Test
    void registrationRequiresThisBrowsersGrantAndClearsItAfterSignup() throws Exception {
        Browser browser = new Browser();
        browser.csrf();
        var direct = browser.send(signup(username(), PASSWORD)).getResponse();
        assertThat(direct.getStatus()).isEqualTo(403);
        assertThat(direct.getContentAsString()).contains("/problems/signup-invite-required");
        assertThat(direct.getCookie("SESSION")).isNull();
        verify(hasher, never()).encode(anyString());

        browser.invite();
        final var beforeSignup = browser.cookies.get("SESSION").getValue();
        assertThat(sessionIdleTimeout(beforeSignup)).isBetween(899, 901);
        assertThat(browser.send(get("/api/v1/auth/invite")).getResponse().getStatus()).isEqualTo(204);
        Browser other = new Browser();
        other.csrf();
        assertThat(other.send(get("/api/v1/auth/invite")).getResponse().getStatus()).isEqualTo(403);
        assertThat(other.send(signup(username(), PASSWORD)).getResponse().getStatus()).isEqualTo(403);
        assertThat(browser.send(signup(username(), "short")).getResponse().getStatus()).isEqualTo(400);
        assertThat(browser.send(get("/api/v1/auth/invite")).getResponse().getStatus()).isEqualTo(204);
        assertThat(browser.send(signup(username(), PASSWORD)).getResponse().getStatus()).isEqualTo(200);
        var afterSignup = browser.cookies.get("SESSION").getValue();
        assertThat(afterSignup).isNotEqualTo(beforeSignup);
        assertThat(sessionIdleTimeout(afterSignup)).isEqualTo((int) Duration.ofDays(30).toSeconds());
        assertThat(browser.send(get("/api/v1/auth/invite")).getResponse().getStatus()).isEqualTo(403);
        assertThat(browser.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(200);
    }

    @Test
    void reservedNameGetsTheAnswerOfAtakenOne() throws Exception {
        Browser owner = new Browser();
        owner.invite();
        String taken = username();
        assertThat(owner.send(signup(taken, PASSWORD)).getResponse().getStatus()).isEqualTo(200);
        String reserved = "Revue_" + username().substring(0, 12);
        Browser visitor = new Browser();
        visitor.invite();

        var takenAnswer = visitor.send(signup(taken, PASSWORD)).getResponse();
        var reservedAnswer = visitor.send(signup(reserved, PASSWORD)).getResponse();

        assertThat(takenAnswer.getStatus()).isEqualTo(409);
        assertThat(reservedAnswer.getStatus()).isEqualTo(409);
        assertThat(reservedAnswer.getContentAsString()).isEqualTo(takenAnswer.getContentAsString());
        assertThat(
            jdbc.queryForObject(
                "select count(*) from users where username = ?",
                Integer.class,
                reserved.toLowerCase(Locale.ROOT)))
            .isZero();
        assertThat(visitor.send(signup(username(), PASSWORD)).getResponse().getStatus()).isEqualTo(200);
    }

    @Test
    void incorrectInvitesLeaveSessionAndAuthenticationAdmissionUntouched(CapturedOutput output) throws Exception {
        Browser browser = new Browser();
        assertThat(mvc.perform(AccountFixtures.verifyInvite()).andReturn().getResponse().getStatus()).isEqualTo(403);
        browser.csrf();
        var admitted = metrics.counter("revue.authentication.admission", "result", "accepted");
        final double admissionCount = admitted.count();
        String guess = "wrong-code-sentinel";
        var result = browser
            .send(post("/api/v1/auth/invite").contentType("application/x-www-form-urlencoded").param("code", guess));
        assertThat(result.getResponse().getStatus()).isEqualTo(400);
        assertThat(result.getResponse().getCookie("SESSION")).isNull();

        browser.invite();
        assertThat(admitted.count()).isEqualTo(admissionCount);
        assertThat(browser.send(get("/api/v1/auth/invite")).getResponse().getStatus()).isEqualTo(204);
        assertThat(StructuredEvents.named(output, "auth.invite_verify"))
            .extracting(event -> event.at("/event/outcome").asString())
            .containsExactly("rejected", "rejected", "success");
        assertThat(output.getOut()).doesNotContain(guess, AccountFixtures.PILOT_INVITE_CODE);
    }

    @Test
    void closedSignupAndUnexpectedInviteOutagesHaveDifferentEvents(CapturedOutput output) throws Exception {
        Browser browser = new Browser();
        browser.csrf();
        doThrow(new AccountProblem(AccountProblem.Kind.SIGNUP_CLOSED, "Account creation is closed right now."))
            .doThrow(new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE))
            .when(invites)
            .verify(anyString());

        var closed = browser.send(AccountFixtures.verifyInvite()).getResponse();
        assertThat(closed.getStatus()).isEqualTo(503);
        assertThat(closed.getContentAsString()).contains("/problems/signup-closed");
        assertThat(browser.send(AccountFixtures.verifyInvite()).getResponse().getStatus()).isEqualTo(503);
        var events = StructuredEvents.named(output, "auth.invite_verify");
        assertThat(events).extracting(event -> event.at("/event/outcome").asString())
            .containsExactly("rejected", "failure");
        assertThat(events).extracting(event -> event.at("/event/reason").asString())
            .containsExactly("signup_closed", "http_error");
        assertThat(events).extracting(event -> event.at("/log/level").asString()).containsExactly("INFO", "ERROR");
    }

    @Test
    void accountEventsCorrelateWithoutLeakingCredentialsOrAcceptingCallerIds(CapturedOutput output) throws Exception {
        Browser browser = new Browser();
        browser.invite();
        String name = username();
        String password = "secret-password-sentinel";
        String forgedId = "caller-supplied-request-id";
        var registered = browser.send(signup(name, password).header("X-Request-Id", forgedId));
        assertThat(registered.getResponse().getStatus()).isEqualTo(200);
        final String sessionCookie = registered.getResponse().getCookie("SESSION").getValue();

        var created = StructuredEvents.named(output, "account.created").getFirst();
        var signedIn = StructuredEvents.named(output, "auth.register").getFirst();
        String operationId = signedIn.at("/operation/id").asString();
        assertThat(UUID.fromString(operationId)).isNotNull();
        assertThat(created.at("/operation/id").asString()).isEqualTo(operationId);
        assertThat(signedIn.at("/state/to").asString()).isEqualTo("authenticated");

        browser.csrf();
        assertThat(browser.send(post("/api/v1/auth/logout")).getResponse().getStatus()).isEqualTo(204);
        browser.csrf();
        assertThat(browser.send(post("/api/v1/auth/logout")).getResponse().getStatus()).isEqualTo(204);
        assertThat(StructuredEvents.named(output, "auth.logout"))
            .extracting(event -> event.at("/event/outcome").asString())
            .containsExactly("success", "no_change");

        browser.csrf();
        assertThat(browser.send(login(name, "invalid-password-sentinel\r\n")).getResponse().getStatus()).isEqualTo(401);
        assertThat(StructuredEvents.named(output, "auth.login")).singleElement().satisfies(event -> {
            assertThat(event.at("/event/outcome").asString()).isEqualTo("rejected");
            assertThat(event.at("/operation/id").asString()).isNotBlank().isNotEqualTo(operationId);
        });
        assertThat(output.getOut())
            .doesNotContain(name, password, sessionCookie, forgedId, "invalid-password-sentinel");
    }

    @Test
    void sessionStoreFailureLeavesAccountCommitVisibleWithoutSessionSuccess(CapturedOutput output) throws Exception {
        Browser browser = new Browser();
        browser.invite();
        String name = username();
        jdbc.execute("""
            ALTER TABLE spring_session ADD CONSTRAINT reject_session_save CHECK (principal_name IS NULL) NOT VALID
            """);
        try {
            assertThatThrownBy(() -> browser.send(signup(name, PASSWORD))).hasRootCauseInstanceOf(PSQLException.class);
        } finally {
            jdbc.execute("ALTER TABLE spring_session DROP CONSTRAINT reject_session_save");
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM users WHERE username = ?", Integer.class, name))
            .isEqualTo(1);
        assertThat(StructuredEvents.named(output, "account.created")).hasSize(1);
        assertThat(StructuredEvents.named(output, "auth.register")).singleElement()
            .satisfies(event -> assertThat(event.at("/event/outcome").asString()).isEqualTo("failure"));
    }

    @Test
    void eightCharacterSignupEstablishesRealSessionWithoutEmail() throws Exception {
        Browser browser = new Browser();
        browser.invite();
        String username = username();
        var response = browser.send(signup(username, PASSWORD));
        assertThat(response.getResponse().getStatus()).isEqualTo(200);
        assertThat(browser.send(get("/api/v1/me")).getResponse().getContentAsString()).contains(username);
        var row = jdbc.queryForMap("select * from users where username = ?", username);
        assertThat(row).containsEntry("email", null).containsEntry("email_verified_at", null);
        assertThat(row.get("password_hash").toString()).startsWith("{argon2id}$argon2id$").doesNotContain(PASSWORD);
        assertThat(
            jdbc.queryForObject("select count(*) from auth_challenges where user_id = ?", Integer.class, row.get("id")))
            .isZero();
    }

    @Test
    void publicSessionStatusChecksEligibilityWithoutLoggingAnAccessDenial(CapturedOutput output) throws Exception {
        Browser browser = new Browser();
        var guest = browser.send(get("/api/v1/auth/session")).getResponse();
        assertThat(guest.getStatus()).isEqualTo(200);
        assertThat(guest.getContentAsString()).isEqualTo("{\"signedIn\":false}");
        assertThat(guest.getHeader("Cache-Control")).contains("no-store", "private");
        assertThat(guest.getCookie("SESSION")).isNull();
        browser.invite();
        String name = username();
        assertThat(browser.send(signup(name, PASSWORD)).getResponse().getStatus()).isEqualTo(200);
        var signedIn = browser.send(get("/api/v1/auth/session")).getResponse();
        assertThat(signedIn.getStatus()).isEqualTo(200);
        assertThat(signedIn.getContentAsString()).isEqualTo("{\"signedIn\":true}");
        jdbc.update("update users set credential_version = credential_version + 1 where username = ?", name);
        var stale = browser.send(get("/api/v1/auth/session")).getResponse();
        assertThat(stale.getStatus()).isEqualTo(200);
        assertThat(stale.getContentAsString()).isEqualTo("{\"signedIn\":false}");
        assertThat(StructuredEvents.named(output, "auth.access_denied")).isEmpty();
        assertThat(StructuredEvents.named(output, "auth.session_invalidated")).hasSize(1);
        assertThat(browser.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(401);
    }

    @Test
    void formTokenNamesItsLearnerAndLeavesAnIneligibleSessionForTheAccountCheck(CapturedOutput output)
        throws Exception {
        Browser browser = new Browser();
        var json = JsonMapper.builder().build();
        var guestToken = json.readTree(browser.csrf().getResponse().getContentAsString());
        assertThat(guestToken.get("username").isNull()).isTrue();
        assertThat(guestToken.propertyNames()).as("the signup check is off")
            .containsExactlyInAnyOrder("token", "headerName", "username");
        browser.invite();
        String name = username();
        assertThat(browser.send(signup(name, PASSWORD)).getResponse().getStatus()).isEqualTo(200);
        assertThat(json.readTree(browser.csrf().getResponse().getContentAsString()).get("username").asString())
            .isEqualTo(name);

        jdbc.update("update users set credential_version = credential_version + 1 where username = ?", name);
        var stale = browser.csrf().getResponse();
        var token = json.readTree(stale.getContentAsString());
        assertThat(token.get("username").isNull()).isTrue();
        assertThat(token.get("token").asString()).isEqualTo(browser.cookies.get("XSRF-TOKEN").getValue());
        assertThat(StructuredEvents.named(output, "auth.session_invalidated")).isEmpty();
        assertThat(browser.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(401);
    }

    @Test
    void currentProfileUsesOneAuthoritativeAccountReadPerRequest(CapturedOutput output) throws Exception {
        Browser browser = new Browser();
        browser.invite();
        String name = username();
        assertThat(browser.send(signup(name, PASSWORD)).getResponse().getStatus()).isEqualTo(200);
        final UUID id = jdbc.queryForObject("select id from users where username = ?", UUID.class, name);
        clearInvocations(accounts);
        var response = browser.send(get("/api/v1/me")).getResponse();
        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(response.getContentAsString()).isEqualTo("{\"username\":\"" + name + "\"}");
        verify(accounts, times(1)).sessionUsername(id, 0);
        jdbc.update("update users set credential_version = credential_version + 1 where id = ?", id);
        var stale = browser.send(get("/api/v1/me")).getResponse();
        assertThat(stale.getStatus()).isEqualTo(401);
        assertThat(stale.getContentAsString()).isEmpty();
        verify(accounts, times(2)).sessionUsername(id, 0);
        var invalidation = StructuredEvents.named(output, "auth.session_invalidated");
        assertThat(invalidation).singleElement()
            .satisfies(event -> assertThat(event.at("/state/to").asString()).isEqualTo("invalidated"));
        assertThat(StructuredEvents.named(output, "auth.access_denied")).singleElement().satisfies(event -> {
            assertThat(event.at("/event/outcome").asString()).isEqualTo("rejected");
            assertThat(event.at("/http/response/status_code").asInt()).isEqualTo(401);
            assertThat(event.at("/operation/id").asString())
                .isEqualTo(invalidation.getFirst().at("/operation/id").asString());
        });
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void operatorResetRestoresAccessAndInvalidatesTheOldPasswordAndSession(boolean quarantined, CapturedOutput output)
        throws Exception {
        String name = username();
        Browser learner = new Browser();
        learner.invite();
        assertThat(learner.send(signup(name, PASSWORD)).getResponse().getStatus()).isEqualTo(200);
        var id = jdbc.queryForObject("select id from users where username = ?", UUID.class, name);
        if (quarantined) {
            jdbc.update("update users set credential_reset_required = true where id = ?", id);
        }

        for (String refused : List.of(PASSWORD, "kanjii7", "sampaguita", name)) {
            assertThatThrownBy(() -> passwordReset.reset(name, refused)).isInstanceOf(IllegalArgumentException.class);
        }
        String newPassword = "sampaguita garland";
        passwordReset.reset(name, newPassword);

        assertThat(learner.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(401);
        assertThat(learner.cookies).doesNotContainKey("SESSION");
        learner.csrf();
        assertThat(learner.send(login(name, PASSWORD)).getResponse().getStatus()).isEqualTo(401);
        assertThat(learner.send(login(name, newPassword)).getResponse().getStatus()).isEqualTo(200);
        assertThat(learner.send(get("/api/v1/me")).getResponse().getContentAsString()).contains(name);
        assertThat(jdbc.queryForMap("select credential_version, credential_reset_required from users where id = ?", id))
            .containsEntry("credential_version", 1L)
            .containsEntry("credential_reset_required", false);
        assertThat(StructuredEvents.named(output, "account.password_reset")).singleElement().satisfies(event -> {
            assertThat(event.at("/entity/id").asString()).isEqualTo(id.toString());
            assertThat(event.at("/state/from").asLong()).isZero();
            assertThat(event.at("/state/to").asLong()).isEqualTo(1);
        });
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void operatorResetCannotChangeSuspendedAccounts(boolean deletionPending) throws Exception {
        String name = username();
        signedIn(name);
        jdbc.update("update users set suspended_at = now() where username = ?", name);
        if (deletionPending) {
            jdbc.update(
                "update users set deletion_request_id = gen_random_uuid(), deletion_requested_at = now(), "
                    + "purge_after = now() + interval '7 days' where username = ?",
                name);
        }

        assertThatThrownBy(() -> passwordReset.reset(name, "sampaguita garland"))
            .isInstanceOf(IllegalStateException.class);
        assertThat(jdbc.queryForObject("select credential_version from users where username = ?", Long.class, name))
            .isZero();
    }

    @Test
    void wrongAndUnknownCredentialsHaveTheSameResponse() throws Exception {
        String username = username();
        Browser owner = new Browser();
        owner.invite();
        assertThat(owner.send(signup(username, PASSWORD)).getResponse().getStatus()).isEqualTo(200);
        Browser attacker = new Browser();
        attacker.csrf();
        var wrong = attacker.send(login(username, "wrongpass"));
        var unknown = attacker.send(login(username(), "wrongpass"));
        assertThat(wrong.getResponse().getStatus()).isEqualTo(401);
        assertThat(unknown.getResponse().getStatus()).isEqualTo(401);
        String wrongBody = wrong.getResponse().getContentAsString();
        assertThat(wrongBody).isEqualTo(unknown.getResponse().getContentAsString());
        assertThat(JsonMapper.builder().build().readTree(wrongBody).path("detail").asString())
            .isEqualTo("Username, email or password is incorrect");
        assertThat(attacker.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(401);
        assertThat(attacker.send(login(username, PASSWORD)).getResponse().getStatus()).isEqualTo(200);
        assertThat(attacker.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(200);
    }

    @Test
    void signInRotatesSessionAndCsrfAndLogoutInvalidatesAccess() throws Exception {
        String username = username();
        Browser browser = new Browser();
        browser.invite();
        assertThat(browser.send(signup(username, PASSWORD)).getResponse().getStatus()).isEqualTo(200);
        final Cookie firstSession = browser.cookies.get("SESSION");
        browser.csrf();
        Cookie firstCsrf = browser.cookies.get("XSRF-TOKEN");
        assertThat(firstCsrf.isHttpOnly()).isTrue();
        assertThat(browser.send(login(username.toUpperCase(java.util.Locale.ROOT), PASSWORD)).getResponse().getStatus())
            .isEqualTo(200);
        assertThat(browser.cookies.get("SESSION").getValue()).isNotEqualTo(firstSession.getValue());
        browser.csrf();
        assertThat(browser.cookies.get("XSRF-TOKEN").getValue()).isNotEqualTo(firstCsrf.getValue());
        assertThat(browser.send(post("/api/v1/auth/logout")).getResponse().getStatus()).isEqualTo(204);
        assertThat(browser.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(401);
    }

    @Test
    void staleVersionsSuspendedAndDeletedAccountsLosePrivateAccess() throws Exception {
        for (String change : new String[] {"credential_version = credential_version + 1", "suspended_at = now()",
            "credential_reset_required = true",
            "deletion_request_id = gen_random_uuid(), deletion_requested_at = "
                + "now(), purge_after = now() + interval '7 days'",
            "email = username || '@example.org', username = null, email_verified_at = now(), "
                + "privacy_accepted_at = now(), privacy_notice_version = 'pilot', adult_confirmed_at = now()"}) {
            String username = username();
            Browser browser = new Browser();
            browser.invite();
            assertThat(browser.send(signup(username, PASSWORD)).getResponse().getStatus()).isEqualTo(200);
            jdbc.update("update users set " + change + " where username = ?", username);
            assertThat(browser.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(401);
        }
    }

    @Test
    void credentialsChangedAfterPasswordProofCannotCreateLearnerSession() throws Exception {
        Browser owner = new Browser();
        owner.invite();
        String name = username();
        assertThat(owner.send(signup(name, PASSWORD)).getResponse().getStatus()).isEqualTo(200);
        Browser returning = new Browser();
        returning.csrf();
        doAnswer(invocation -> {
            Object matched = invocation.callRealMethod();
            // Commit a credential change after hashing but before the login transaction checks the
            // version.
            jdbc.update("update users set credential_version = credential_version + 1 where username = ?", name);
            return matched;
        }).when(hasher).matches(anyString(), any());
        try {
            assertThat(returning.send(login(name, PASSWORD)).getResponse().getStatus()).isEqualTo(401);
        } finally {
            reset(hasher);
        }
        assertThat(returning.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(401);
        assertThat(returning.send(login(name, PASSWORD)).getResponse().getStatus()).isEqualTo(200);
    }

    @Test
    void credentialChangeAfterSessionEstablishmentIsRejectedAndClearsTheSession() throws Exception {
        Browser browser = new Browser();
        browser.invite();
        String name = username();
        assertThat(browser.send(signup(name, PASSWORD)).getResponse().getStatus()).isEqualTo(200);
        browser.csrf();
        doAnswer(invocation -> {
            invocation.callRealMethod();
            jdbc.update("update users set credential_version = credential_version + 1 where username = ?", name);
            return null;
        }).when(session).establish(any());
        try {
            assertThat(browser.send(login(name, PASSWORD)).getResponse().getStatus()).isEqualTo(401);
        } finally {
            reset(session);
        }
        assertThat(browser.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(401);
    }

    @Test
    void unavailableAdmissionStorageReturnsRetryFeedbackAndReleasesItsPermit() throws Exception {
        Browser browser = new Browser();
        browser.csrf();
        var unavailable = metrics.counter("revue.authentication.admission", "result", "store_unavailable");
        double before = unavailable.count();
        var held = new ArrayList<Connection>();
        String name = username();
        try {
            for (int i = 0; i < pool.getMaximumPoolSize(); i++) {
                held.add(pool.getConnection());
            }
            var rejected = browser.send(login(name, PASSWORD)).getResponse();
            assertThat(rejected.getStatus()).isEqualTo(429);
            assertThat(rejected.getHeader("Retry-After")).isEqualTo("60");
            assertThat(unavailable.count()).isEqualTo(before + 1);
        } finally {
            for (var connection : held) {
                connection.close();
            }
        }
        assertThat(browser.send(login(name, PASSWORD)).getResponse().getStatus()).isEqualTo(401);
    }

    @Test
    void sessionChecksAskBrowsersToRetryWhileNoDatabaseConnectionIsAvailable(CapturedOutput output) throws Exception {
        Browser browser = signedIn(username());
        var unavailable = metrics.counter("revue.session.database.unavailable");
        double before = unavailable.count();
        var held = new ArrayList<Connection>();
        try {
            for (int i = 0; i < pool.getMaximumPoolSize(); i++) {
                held.add(pool.getConnection());
            }
            for (String check : List.of("/api/v1/auth/session", "/api/v1/me", "/api/v1/auth/signup")) {
                var visitor = check.equals("/api/v1/auth/signup") ? new Browser() : browser;
                var answer = visitor.send(get(check)).getResponse();
                assertThat(answer.getStatus()).as(check).isEqualTo(503);
                assertThat(answer.getHeader("Retry-After")).as(check).isEqualTo("1");
                assertThat(answer.getHeader("Cache-Control")).as(check).contains("private", "no-store");
                assertThat(answer.getContentAsByteArray()).as(check).isEmpty();
            }
        } finally {
            for (var connection : held) {
                connection.close();
            }
        }
        assertThat(unavailable.count()).isEqualTo(before + 3);
        var events = StructuredEvents.named(output, "service.database_unavailable");
        assertThat(events).extracting(event -> event.at("/endpoint/group").asString())
            .containsExactly("session_check", "session_check", "session_check");
        assertThat(events).allSatisfy(event -> {
            assertThat(event.at("/log/level").asString()).isEqualTo("WARN");
            assertThat(event.at("/event/outcome").asString()).isEqualTo("failure");
            assertThat(event.at("/error/message").asString()).contains("total=");
            assertThat(event.at("/error/stack_trace").isMissingNode()).isTrue();
            assertThat(event.at("/operation/id").asString()).isNotBlank();
        });
        assertThat(browser.send(get("/api/v1/auth/session")).getResponse().getContentAsString())
            .isEqualTo("{\"signedIn\":true}");
        assertThat(browser.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(200);
    }

    @Test
    void overlappingAuthenticationReturnsRetryFeedbackAndCanSucceedAfterRelease() throws Exception {
        Browser browser = new Browser();
        browser.invite();
        String name = username();
        try (var _ = admission.enter("other-operation")) {
            var rejected = browser.send(signup(name, PASSWORD)).getResponse();
            assertThat(rejected.getStatus()).isEqualTo(429);
            assertThat(rejected.getHeader("Retry-After")).isEqualTo("1");
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM users WHERE username = ?", Long.class, name)).isZero();
        assertThat(browser.send(signup(name, PASSWORD)).getResponse().getStatus()).isEqualTo(200);
    }

    @Test
    void anExhaustedSignupBudgetKeepsTheLongerRetryDelay() throws Exception {
        Browser browser = new Browser();
        browser.invite();
        String name = username();
        for (int i = 0; i < 10; i++) {
            admission.enter(name).close();
        }

        var rejected = browser.send(signup(name, PASSWORD)).getResponse();

        assertThat(rejected.getStatus()).isEqualTo(429);
        assertThat(rejected.getHeader("Retry-After")).isEqualTo("60");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM users WHERE username = ?", Long.class, name)).isZero();
    }

    @Test
    void missingCsrfCannotRegister() throws Exception {
        assertThat(mvc.perform(signup(username(), PASSWORD)).andReturn().getResponse().getStatus()).isEqualTo(403);
    }

    @ParameterizedTest
    @CsvSource({"kanjii7, Use a password of 8–64 characters",
        "01/15/2004, Numbers alone are easy to guess. Add a word.",
        "MahalKita, That password is too common. Add a word or two.",
        "Juan_DelaCruz, That password is too common. Add a word or two."})
    void signupSaysWhyItRefusesPasswords(String password, String reason) throws Exception {
        String username = "juan_delacruz";
        Browser browser = new Browser();
        browser.invite();

        var refused = browser.send(signup(username, password)).getResponse();

        assertThat(refused.getStatus()).isEqualTo(400);
        assertThat(JsonMapper.builder().build().readTree(refused.getContentAsByteArray()).path("detail").asString())
            .isEqualTo(reason);
        assertThat(jdbc.queryForObject("select count(*) from users where username = ?", Integer.class, username))
            .isZero();
    }

    @Test
    void olderSignupFormsCanStillRegisterWithoutConfirmations() throws Exception {
        Browser browser = new Browser();
        browser.invite();
        var request = signup(username(), PASSWORD).param("privacy", "false").param("adult", "false");
        assertThat(browser.send(request).getResponse().getStatus()).isEqualTo(200);
        assertThat(browser.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(200);
    }

    @Test
    void savesShownConsentVersionsAndNothingForOlderPages() throws Exception {
        String consenting = username();
        assertThat(signupStatus(consenting, Map.of(LINE_VERSION, "2026-12-26", NOTICE_VERSION, "2026-12-25")))
            .isEqualTo(200);
        String earlierPage = username();
        assertThat(signupStatus(earlierPage, Map.of())).isEqualTo(200);

        assertThat(consentOf(consenting)).containsEntry("signup_consent_version", "2026-12-26")
            .containsEntry("privacy_notice_version", "2026-12-25")
            .doesNotContainEntry("privacy_accepted_at", null);
        assertThat(consentOf(earlierPage)).hasSize(3).allSatisfy((_, value) -> assertThat(value).isNull());
    }

    @ParameterizedTest
    @CsvSource(textBlock = """
        2026-12-26,
        , 2026-12-25
        2026-12-26, latest
        <b>, 2026-12-25
        """)
    void refusesConsentVersionsThatNoPageSends(@Nullable String line, @Nullable String notice) throws Exception {
        String name = username();
        Map<String, String> versions = new HashMap<>();
        if (line != null) {
            versions.put(LINE_VERSION, line);
        }
        if (notice != null) {
            versions.put(NOTICE_VERSION, notice);
        }

        assertThat(signupStatus(name, versions)).isEqualTo(400);
        assertThat(jdbc.queryForObject("select count(*) from users where username = ?", Integer.class, name)).isZero();
    }

    private int signupStatus(String name, Map<String, String> versions) throws Exception {
        Browser browser = new Browser();
        browser.invite();
        var request = signup(name, PASSWORD);
        versions.forEach(request::param);
        return browser.send(request).getResponse().getStatus();
    }

    private Map<String, Object> consentOf(String name) {
        return jdbc.queryForMap(
            "select signup_consent_version, privacy_notice_version, privacy_accepted_at from users where username = ?",
            name);
    }

    @Test
    void duplicateUsernameNeverSignsInTheRequester() throws Exception {
        String username = username();
        Browser owner = new Browser();
        owner.invite();
        assertThat(owner.send(signup(username, PASSWORD)).getResponse().getStatus()).isEqualTo(200);
        Browser other = new Browser();
        other.invite();
        assertThat(other.send(signup(username, "another-password")).getResponse().getStatus()).isEqualTo(409);
        assertThat(other.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(401);
        assertThat(other.send(get("/api/v1/auth/invite")).getResponse().getStatus()).isEqualTo(204);
    }

    @Test
    void recentSessionTouchesAreSkippedAndFiveMinuteOldOnesAreWritten() throws Exception {
        Browser browser = signedIn(username());
        String id = sessionId(browser.cookies.get("SESSION").getValue());
        long signedUp = lastAccess(id);
        assertThat(browser.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(200);
        assertThat(lastAccess(id)).isEqualTo(signedUp);

        age(id, Duration.ofMinutes(5));
        long beforeRequest = System.currentTimeMillis();
        assertThat(browser.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(200);
        assertThat(lastAccess(id)).isGreaterThanOrEqualTo(beforeRequest);
    }

    @Test
    void logoutCredentialChangesAndDeletionRefuseTheNextRequestAfterSkippedTouches() throws Exception {
        for (String revocation : new String[] {"logout", "credential_version = credential_version + 1",
            "deletion_request_id = gen_random_uuid(), deletion_requested_at = now(), "
                + "purge_after = now() + interval '7 days'"}) {
            String username = username();
            Browser browser = signedIn(username);
            Cookie signedIn = browser.cookies.get("SESSION");
            String id = sessionId(signedIn.getValue());
            long touched = lastAccess(id);
            assertThat(browser.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(200);
            assertThat(lastAccess(id)).isEqualTo(touched);
            if ("logout".equals(revocation)) {
                browser.csrf();
                assertThat(browser.send(post("/api/v1/auth/logout")).getResponse().getStatus()).isEqualTo(204);
                browser.cookies.put("SESSION", signedIn);
            } else {
                jdbc.update("update users set " + revocation + " where username = ?", username);
            }
            assertThat(browser.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(401);
        }
    }

    @Test
    void sessionsEndThirtyIdleDaysAfterTheirStoredLastAccess() throws Exception {
        Browser browser = signedIn(username());
        String id = sessionId(browser.cookies.get("SESSION").getValue());
        age(id, Duration.ofDays(30).minusMinutes(1));
        assertThat(browser.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(200);

        age(id, Duration.ofDays(30));
        assertThat(browser.send(get("/api/v1/me")).getResponse().getStatus()).isEqualTo(401);
    }

    @Test
    void olderSevenDaySessionsGetThirtyDaysAtTheNextSignIn() throws Exception {
        String username = username();
        Browser browser = signedIn(username);
        jdbc.update(
            "UPDATE spring_session SET max_inactive_interval = ? WHERE session_id = ?",
            Duration.ofDays(7).toSeconds(),
            sessionId(browser.cookies.get("SESSION").getValue()));
        browser.csrf();

        assertThat(browser.send(login(username, PASSWORD)).getResponse().getStatus()).isEqualTo(200);

        assertThat(sessionIdleTimeout(browser.cookies.get("SESSION").getValue()))
            .isEqualTo((int) Duration.ofDays(30).toSeconds());
    }

    private Browser signedIn(String username) throws Exception {
        Browser browser = new Browser();
        browser.invite();
        assertThat(browser.send(signup(username, PASSWORD)).getResponse().getStatus()).isEqualTo(200);
        return browser;
    }

    private long lastAccess(String sessionId) {
        return jdbc
            .queryForObject("SELECT last_access_time FROM spring_session WHERE session_id = ?", Long.class, sessionId);
    }

    private void age(String sessionId, Duration idle) {
        jdbc.update(
            "UPDATE spring_session SET last_access_time = last_access_time - ? WHERE session_id = ?",
            idle.toMillis(),
            sessionId);
    }

    private static String sessionId(String cookie) {
        return new String(Base64.getDecoder().decode(cookie), StandardCharsets.UTF_8);
    }

    private int sessionIdleTimeout(String cookie) {
        return jdbc.queryForObject(
            "SELECT max_inactive_interval FROM spring_session WHERE session_id = ?",
            Integer.class,
            sessionId(cookie));
    }

    private String username() {
        return UUID.randomUUID().toString().replace("-", "");
    }

    private final class Browser extends AccountBrowser {
        Browser() {
            super(mvc);
        }
    }
}
