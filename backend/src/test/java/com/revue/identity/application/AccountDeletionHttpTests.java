package com.revue.identity.application;

import static com.revue.identity.AccountBrowser.login;
import static com.revue.identity.AccountBrowser.signup;
import static com.revue.identity.AccountFixtures.PASSWORD;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.within;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.reset;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountBrowser;
import com.revue.identity.domain.DeletionRequest;
import jakarta.servlet.http.Cookie;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.extension.ExtendWith;
import org.postgresql.util.PSQLException;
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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(properties = "revue.content.publish=false")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class AccountDeletionHttpTests {
    private static final int THIRTY_DAYS_IN_SECONDS = 2_592_000;

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private PlatformTransactionManager transactions;
    @Autowired
    private DeletionCommit commit;
    @Autowired
    private OperatorPasswordReset passwordReset;
    @Autowired
    private AuthenticationAdmission admission;
    @MockitoSpyBean
    private PasswordHasher hasher;
    @MockitoSpyBean
    private LoginCommit login;

    @Test
    void requestSignsOutEveryBrowserAndRecordsTheDeadlineOnce(CapturedOutput output) throws Exception {
        String name = username();
        final AccountBrowser phone = signedUp(name);
        final AccountBrowser laptop = signedIn(name);
        phone.csrf();

        var answer = send(phone, requestDeletion(PASSWORD));

        assertThat(answer.getStatus()).isEqualTo(202);
        assertThat(answer.getHeader("Cache-Control")).contains("no-store", "private");
        assertThat(phone.cookies).doesNotContainKey("SESSION");
        assertThat(status(phone, get("/api/v1/me"))).isEqualTo(401);
        assertThat(status(laptop, get("/api/v1/me"))).isEqualTo(401);
        Instant deadline = Instant.parse(json(answer).get("purgeAfter").asString());
        assertThat(deadline).isCloseTo(Instant.now().plus(Duration.ofDays(7)), within(1, ChronoUnit.MINUTES))
            .isEqualTo(deadline(name));
        String request = json(answer).get("requestId").asString();
        assertThat(journal(name)).containsExactly("SCHEDULED");
        assertThat(requestId(name)).hasToString(request);
        assertThat(journalDeadlines(name)).containsExactly(deadline);
        assertDeletionEvent(output, "account.deletion_scheduled", name, request, deadline);
    }

    @Test
    void signInDuringTheWindowShowsOnlyTheDeadline(CapturedOutput output) throws Exception {
        String name = username();
        AccountBrowser browser = waitingForDeletion(name);
        browser.csrf();
        final Cookie formToken = browser.cookies.get("XSRF-TOKEN");

        var answer = send(browser, login(name, PASSWORD));

        assertProblem(answer, 409, "/problems/account-deletion-pending");
        var status = send(browser, get("/api/v1/auth/deletion"));
        assertThat(status.getStatus()).isEqualTo(200);
        assertThat(json(status).propertyNames()).containsExactly("purgeAfter");
        assertThat(Instant.parse(json(status).get("purgeAfter").asString())).isEqualTo(deadline(name));
        for (String privatePage : List.of("/api/v1/me", "/api/v1/decks", "/api/v1/me/study-settings")) {
            assertThat(status(browser, get(privatePage))).as(privatePage).isEqualTo(401);
        }
        assertThat(json(browser.csrf().getResponse()).get("username").isNull()).isTrue();
        assertThat(browser.cookies.get("XSRF-TOKEN").getValue()).isNotEqualTo(formToken.getValue());
        assertThat(StructuredEvents.named(output, "account.deletion_recovery_opened")).singleElement()
            .satisfies(event -> assertThat(event.at("/account/id").asString()).isEqualTo(accountId(name).toString()));
        assertThat(StructuredEvents.named(output, "auth.login")).singleElement()
            .satisfies(event -> assertThat(event.at("/event/reason").asString()).isEqualTo("deletion_pending"));
    }

    @Test
    void recoverySignInEndsAnotherLearnersSessionInThatBrowser() throws Exception {
        String leaving = username();
        waitingForDeletion(leaving);
        AccountBrowser shared = signedUp(username());
        shared.csrf();
        final Cookie classmatesSession = shared.cookies.get("SESSION");

        assertThat(status(shared, login(leaving, PASSWORD))).isEqualTo(409);

        assertThat(status(shared, get("/api/v1/me"))).isEqualTo(401);
        assertThat(status(shared, get("/api/v1/auth/deletion"))).isEqualTo(200);
        shared.cookies.put("SESSION", classmatesSession);
        assertThat(status(shared, get("/api/v1/me"))).isEqualTo(401);
    }

    @Test
    void cancelRestoresAnOrdinarySessionAndEndsOtherRecoveries(CapturedOutput output) throws Exception {
        String name = username();
        AccountBrowser browser = waitingForDeletion(name);
        openRecovery(browser, name);
        AccountBrowser other = new AccountBrowser(mvc);
        openRecovery(other, name);
        final Instant deadline = deadline(name);
        final String request = requestId(name).toString();

        var answer = send(browser, cancel());

        assertThat(answer.getStatus()).isEqualTo(200);
        assertThat(json(answer).get("username").asString()).isEqualTo(name);
        assertThat(status(browser, get("/api/v1/me"))).isEqualTo(200);
        assertThat(status(browser, get("/api/v1/auth/deletion"))).isEqualTo(403);
        assertThat(idleTimeout(browser)).isEqualTo(THIRTY_DAYS_IN_SECONDS);
        assertThat(requestId(name)).isNull();
        assertThat(journal(name)).containsExactly("SCHEDULED", "CANCELLED");
        assertDeletionEvent(output, "account.deletion_cancelled", name, request, deadline);

        assertProblem(send(other, get("/api/v1/auth/deletion")), 403, "/problems/deletion-recovery-required");
        other.csrf();
        assertProblem(send(other, cancel()), 403, "/problems/deletion-recovery-required");
        assertThat(status(other, get("/api/v1/me"))).isEqualTo(401);
        assertThat(journal(name)).containsExactly("SCHEDULED", "CANCELLED");
        assertThat(StructuredEvents.named(output, "account.deletion_cancel"))
            .extracting(event -> event.at("/event/reason").asString())
            .contains("deletion_recovery_required");
    }

    @Test
    void signingInAsAnotherLearnerDropsTheRecovery() throws Exception {
        String leaving = username();
        AccountBrowser browser = waitingForDeletion(leaving);
        String classmate = username();
        signedUp(classmate);
        openRecovery(browser, leaving);
        assertThat(idleTimeout(browser)).isBetween(599, 601);

        assertThat(status(browser, login(classmate, PASSWORD))).isEqualTo(200);

        assertThat(status(browser, get("/api/v1/auth/deletion"))).isEqualTo(403);
        assertThat(idleTimeout(browser)).isEqualTo(THIRTY_DAYS_IN_SECONDS);
    }

    @Test
    void recoveryForAnEarlierRequestCannotCancelLaterOne() throws Exception {
        String name = username();
        AccountBrowser earlier = waitingForDeletion(name);
        openRecovery(earlier, name);
        jdbc.update("update users set deletion_request_id = gen_random_uuid() where username = ?", name);

        assertThat(status(earlier, cancel())).isEqualTo(403);

        assertThat(requestId(name)).isNotNull();
    }

    @Test
    @Timeout(60)
    void cancelThatWaitsForTheAccountUntilTheDeadlineIsRefused() throws Exception {
        String name = username();
        AccountBrowser browser = waitingForDeletion(name);
        openRecovery(browser, name);
        try (var requests = Executors.newSingleThreadExecutor()) {
            var answer = new TransactionTemplate(transactions).execute(_ -> {
                jdbc.update(
                    "update users set purge_after = clock_timestamp() + interval '2 seconds' where username = ?",
                    name);
                var cancelling = requests.submit(() -> send(browser, cancel()));
                waitUntilAnotherConnectionWaitsForLock();
                jdbc.execute("select pg_sleep(2.1)");
                return cancelling;
            }).get();

            assertProblem(answer, 409, "/problems/deletion-deadline-passed");
        }
        assertProblem(send(browser, get("/api/v1/auth/deletion")), 409, "/problems/deletion-deadline-passed");
        assertThat(journal(name)).containsExactly("SCHEDULED");
        assertThat(requestId(name)).isNotNull();
    }

    @Test
    @Timeout(60)
    void cancelThatWaitsForThePurgeIsRefused() throws Exception {
        String name = username();
        final AccountBrowser browser = waitingForDeletion(name);
        openRecovery(browser, name);
        UUID account = accountId(name);
        try (var requests = Executors.newSingleThreadExecutor()) {
            var answer = new TransactionTemplate(transactions).execute(_ -> {
                jdbc.update("delete from users where id = ?", account);
                var cancelling = requests.submit(() -> send(browser, cancel()));
                waitUntilAnotherConnectionWaitsForLock();
                return cancelling;
            }).get();

            assertProblem(answer, 403, "/problems/deletion-recovery-required");
        }
        assertThat(jdbc.queryForList("select event from account_deletions where user_id = ?", String.class, account))
            .containsExactly("SCHEDULED");
    }

    @Test
    void afterTheDeadlineTheAccountLooksUnknownUntilThePurge() throws Exception {
        String name = username();
        AccountBrowser browser = waitingForDeletion(name);
        final long version = credentialVersion(name);
        jdbc.update("update users set purge_after = now() where username = ?", name);
        browser.csrf();

        var expired = send(browser, login(name, PASSWORD));
        var unknown = send(browser, login(username(), PASSWORD));

        assertThat(expired.getStatus()).isEqualTo(401);
        assertThat(expired.getContentAsString()).isEqualTo(unknown.getContentAsString());
        assertThat(browser.cookies).doesNotContainKey("SESSION");
        assertThatThrownBy(() -> passwordReset.reset(name, "sampaguita garland"))
            .isInstanceOf(IllegalStateException.class);
        assertThat(credentialVersion(name)).isEqualTo(version);
    }

    @Test
    void wrongPasswordHidesThatTheAccountIsWaiting() throws Exception {
        String name = username();
        AccountBrowser browser = waitingForDeletion(name);
        browser.csrf();

        var wrong = send(browser, login(name, "wrongpass"));
        var unknown = send(browser, login(username(), "wrongpass"));

        assertThat(wrong.getStatus()).isEqualTo(401);
        assertThat(wrong.getContentAsString()).isEqualTo(unknown.getContentAsString());
    }

    @Test
    void passwordResetKeepsTheDeadlineAndOnlyTheNewPasswordCanCancel() throws Exception {
        String name = username();
        AccountBrowser browser = waitingForDeletion(name);
        openRecovery(browser, name);
        final Instant deadline = deadline(name);
        final UUID request = requestId(name);

        passwordReset.reset(name, "sampaguita garland");

        assertThat(deadline(name)).isEqualTo(deadline);
        assertThat(requestId(name)).isEqualTo(request);
        assertThat(status(browser, cancel())).isEqualTo(403);
        assertThat(status(browser, login(name, PASSWORD))).isEqualTo(401);
        assertThat(status(browser, login(name, "sampaguita garland"))).isEqualTo(409);
        browser.csrf();
        assertThat(status(browser, cancel())).isEqualTo(200);
    }

    @Test
    void passwordResetDuringTheRequestStopsIt() throws Exception {
        String name = username();
        AccountBrowser browser = signedUp(name);
        browser.csrf();
        doAnswer(invocation -> {
            Object matched = invocation.callRealMethod();
            jdbc.update("update users set credential_version = credential_version + 1 where username = ?", name);
            return matched;
        }).when(hasher).matches(anyString(), any());
        try {
            assertThat(status(browser, requestDeletion(PASSWORD))).isEqualTo(401);
        } finally {
            reset(hasher);
        }

        assertThat(requestId(name)).isNull();
        assertThat(journal(name)).isEmpty();
    }

    @Test
    void twoRequestsTogetherShareOneDeadline() throws Exception {
        String name = username();
        signedUp(name);
        UUID account = accountId(name);
        var together = new CyclicBarrier(2);
        Callable<DeletionRequest> request = () -> {
            together.await();
            return commit.schedule(account, 0);
        };

        try (var requests = Executors.newFixedThreadPool(2)) {
            var first = requests.submit(request);
            var second = requests.submit(request);
            assertThat(first.get()).isEqualTo(second.get());
        }

        assertThat(credentialVersion(name)).isEqualTo(1);
        assertThat(journal(name)).containsExactly("SCHEDULED");
    }

    @Test
    void failedJournalRowUndoesTheRequestAndTheCancel(CapturedOutput output) throws Exception {
        String active = username();
        final AccountBrowser staying = signedUp(active);
        staying.csrf();
        String waiting = username();
        final AccountBrowser cancelling = waitingForDeletion(waiting);
        openRecovery(cancelling, waiting);
        jdbc.execute(
            "alter table account_deletions add constraint refuse_new_rows check (user_id not in ('" + accountId(active)
                + "', '" + accountId(waiting) + "')) not valid");
        try {
            assertThatThrownBy(() -> staying.send(requestDeletion(PASSWORD)))
                .hasRootCauseInstanceOf(PSQLException.class);
            assertThatThrownBy(() -> cancelling.send(cancel())).hasRootCauseInstanceOf(PSQLException.class);
        } finally {
            jdbc.execute("alter table account_deletions drop constraint refuse_new_rows");
        }

        assertThat(requestId(active)).isNull();
        assertThat(status(staying, get("/api/v1/me"))).isEqualTo(200);
        assertThat(requestId(waiting)).isNotNull();
        assertThat(credentialVersion(waiting)).isEqualTo(1);
        assertThat(StructuredEvents.named(output, "account.deletion_scheduled")).hasSize(1);
        assertThat(StructuredEvents.named(output, "account.deletion_cancelled")).isEmpty();
        assertThat(List.of("account.deletion_request", "account.deletion_cancel")).allSatisfy(
            command -> assertThat(StructuredEvents.named(output, command)).singleElement()
                .satisfies(event -> assertThat(event.at("/event/outcome").asString()).isEqualTo("failure")));
    }

    @Test
    void wrongPasswordKeepsTheSessionAndSharesTheSignInLimit(CapturedOutput output) throws Exception {
        String name = username();
        AccountBrowser browser = signedUp(name);
        browser.csrf();
        jdbc.update("delete from authentication_attempts");

        assertProblem(send(browser, requestDeletion("wrongpass")), 400, "/problems/wrong-password");
        assertProblem(send(browser, requestDeletion("short")), 400, "/problems/wrong-password");
        assertThat(status(browser, get("/api/v1/me"))).isEqualTo(200);
        for (int attempt = 0; attempt < 9; attempt++) {
            admission.enter(name).close();
        }
        var limited = send(browser, requestDeletion(PASSWORD));

        assertThat(limited.getStatus()).isEqualTo(429);
        assertThat(limited.getHeader("Retry-After")).isEqualTo("60");
        assertThat(requestId(name)).isNull();
        assertThat(StructuredEvents.named(output, "account.deletion_request"))
            .extracting(event -> event.at("/event/reason").asString())
            .containsExactly("wrong_password", "wrong_password", "admission_limited");
    }

    @Test
    void recoveryEndsAtItsOwnExpiryEvenWhileTheSessionIsInUse() throws Exception {
        String name = username();
        AccountBrowser browser = waitingForDeletion(name);
        doAnswer(invocation -> {
            var recovery = ((LoginCommit.WaitingForDeletion) invocation.callRealMethod()).recovery();
            return new LoginCommit.WaitingForDeletion(
                new DeletionRecovery(
                    recovery.accountId(),
                    recovery.requestId(),
                    recovery.credentialVersion(),
                    Instant.now().plusSeconds(3)));
        }).when(login).confirmSignIn(any(), anyLong());
        try {
            openRecovery(browser, name);
        } finally {
            reset(login);
        }
        jdbc.update(
            "update spring_session set max_inactive_interval = 600, expiry_time = expiry_time + 600000 "
                + "where session_id = ?",
            browser.sessionId());
        assertThat(status(browser, get("/api/v1/auth/deletion"))).isEqualTo(200);

        await().atMost(Duration.ofSeconds(10))
            .untilAsserted(() -> assertThat(status(browser, get("/api/v1/auth/deletion"))).isEqualTo(403));

        assertThat(status(browser, cancel())).isEqualTo(403);
        assertThat(idleTimeout(browser)).isEqualTo(600);
        assertThat(requestId(name)).isNotNull();
    }

    @Test
    void laterSignInRemovesExpiredRecoveriesAndKeepsTheOthers() throws Exception {
        String name = username();
        final AccountBrowser expired = waitingForDeletion(name);
        openRecovery(expired, name);
        jdbc.update("update spring_session set expiry_time = 0 where session_id = ?", expired.sessionId());
        final AccountBrowser tablet = new AccountBrowser(mvc);
        openRecovery(tablet, name);
        final AccountBrowser phone = new AccountBrowser(mvc);

        openRecovery(phone, name);

        assertThat(jdbc.queryForObject("select count(*) from spring_session where expiry_time = 0", Integer.class))
            .isZero();
        assertThat(status(tablet, get("/api/v1/auth/deletion"))).isEqualTo(200);
        assertThat(status(phone, get("/api/v1/auth/deletion"))).isEqualTo(200);
    }

    @Test
    void failedRemovalOfExpiredRecoveriesIsLoggedAndStillOpensTheNewOne(CapturedOutput output) throws Exception {
        String name = username();
        final AccountBrowser expired = waitingForDeletion(name);
        openRecovery(expired, name);
        jdbc.update("update spring_session set expiry_time = 0 where session_id = ?", expired.sessionId());
        final AccountBrowser phone = new AccountBrowser(mvc);
        jdbc.execute("""
            create function refuse_session_removal() returns trigger language plpgsql as
            $$ begin raise exception 'removal refused'; end $$
            """);
        jdbc.execute(
            "create trigger refuse_session_removal before delete on spring_session "
                + "for each row execute function refuse_session_removal()");
        try {
            openRecovery(phone, name);
        } finally {
            jdbc.execute("drop trigger refuse_session_removal on spring_session");
            jdbc.execute("drop function refuse_session_removal()");
        }

        assertThat(status(phone, get("/api/v1/auth/deletion"))).isEqualTo(200);
        assertThat(StructuredEvents.named(output, "session.cleanup")).last().satisfies(event -> {
            assertThat(event.at("/event/outcome").asString()).isEqualTo("failure");
            assertThat(event.at("/job/trigger").asString()).isEqualTo("deletion_sign_in");
            assertThat(event.at("/operation/id").asString()).isNotBlank();
        });
    }

    @Test
    void newInviteReplacesTheRecoveryAndKeepsItsOwnLifetime() throws Exception {
        String name = username();
        AccountBrowser browser = waitingForDeletion(name);
        openRecovery(browser, name);

        browser.invite();

        assertThat(status(browser, get("/api/v1/auth/deletion"))).isEqualTo(403);
        assertThat(status(browser, get("/api/v1/auth/invite"))).isEqualTo(204);
        assertThat(idleTimeout(browser)).isBetween(899, 901);
    }

    @Test
    void suspendedAccountCanCancelButNotSignIn(CapturedOutput output) throws Exception {
        String name = username();
        AccountBrowser browser = waitingForDeletion(name);
        jdbc.update("update users set suspended_at = now() where username = ?", name);
        openRecovery(browser, name);

        assertThat(status(browser, cancel())).isEqualTo(204);

        assertThat(requestId(name)).isNull();
        assertThat(journal(name)).containsExactly("SCHEDULED", "CANCELLED");
        assertThat(browser.cookies).doesNotContainKey("SESSION");
        browser.csrf();
        assertThat(status(browser, login(name, PASSWORD))).isEqualTo(401);
        assertThat(StructuredEvents.named(output, "account.deletion_cancelled")).singleElement()
            .satisfies(event -> assertThat(event.at("/state/to").asString()).isEqualTo("SUSPENDED"));
        assertThat(StructuredEvents.named(output, "account.deletion_cancel")).singleElement()
            .satisfies(event -> assertThat(event.at("/event/outcome").asString()).isEqualTo("success"));
    }

    @Test
    void signOutEndsTheRecovery(CapturedOutput output) throws Exception {
        String name = username();
        AccountBrowser browser = waitingForDeletion(name);
        openRecovery(browser, name);

        assertThat(status(browser, post("/api/v1/auth/logout"))).isEqualTo(204);
        assertThat(StructuredEvents.named(output, "auth.logout")).singleElement().satisfies(event -> {
            assertThat(event.at("/event/outcome").asString()).isEqualTo("success");
            assertThat(event.at("/state/from").asString()).isEqualTo("deletion_recovery");
        });

        assertThat(status(browser, get("/api/v1/auth/deletion"))).isEqualTo(403);
        assertThat(requestId(name)).isNotNull();
    }

    @Test
    void deletionNeedsTheLearnerThePageWasOpenedForAndSmallForm(CapturedOutput output) throws Exception {
        AccountBrowser guest = new AccountBrowser(mvc);
        guest.csrf();
        assertThat(status(guest, requestDeletion(PASSWORD))).isEqualTo(401);
        String name = username();
        AccountBrowser browser = signedUp(name);
        browser.csrf();

        assertThat(status(browser, requestDeletion(PASSWORD).header("X-Revue-Learner", "someone"))).isEqualTo(403);
        assertThat(status(browser, requestDeletion(PASSWORD).content("x".repeat(9000)))).isEqualTo(413);

        assertThat(requestId(name)).isNull();
        assertThat(StructuredEvents.named(output, "account.deletion_request"))
            .extracting(event -> event.at("/event/reason").asString())
            .containsExactly("authentication_required_or_rejected", "learner_mismatch", "request_too_large");
        assertThat(StructuredEvents.named(output, "auth.access_denied")).isEmpty();
    }

    @Test
    void sixCharacterPasswordsStillSignInAndDeleteTheirAccounts() throws Exception {
        String sixCharacters = "kanjii";
        String name = username();
        signedUp(name);
        jdbc.update(
            "update users set password_hash = ? where username = ?",
            hasher.encode(sixCharacters).value(),
            name);
        var browser = new AccountBrowser(mvc);
        browser.csrf();

        assertThat(status(browser, login(name, sixCharacters))).isEqualTo(200);
        browser.csrf();
        assertThat(status(browser, requestDeletion(sixCharacters))).isEqualTo(202);
    }

    private AccountBrowser signedUp(String name) throws Exception {
        var browser = new AccountBrowser(mvc);
        browser.invite();
        assertThat(status(browser, signup(name, PASSWORD))).isEqualTo(200);
        return browser;
    }

    private AccountBrowser signedIn(String name) throws Exception {
        var browser = new AccountBrowser(mvc);
        browser.csrf();
        assertThat(status(browser, login(name, PASSWORD))).isEqualTo(200);
        return browser;
    }

    private AccountBrowser waitingForDeletion(String name) throws Exception {
        var browser = signedUp(name);
        browser.csrf();
        assertThat(status(browser, requestDeletion(PASSWORD))).isEqualTo(202);
        return browser;
    }

    private void openRecovery(AccountBrowser browser, String name) throws Exception {
        browser.csrf();
        assertThat(status(browser, login(name, PASSWORD))).isEqualTo(409);
        browser.csrf();
    }

    private static MockHttpServletRequestBuilder requestDeletion(String password) {
        return post("/api/v1/me/deletion").contentType("application/x-www-form-urlencoded").param("password", password);
    }

    private static MockHttpServletRequestBuilder cancel() {
        return post("/api/v1/auth/deletion/cancel");
    }

    private static MockHttpServletResponse send(AccountBrowser browser, MockHttpServletRequestBuilder request)
        throws Exception {
        return browser.send(request).getResponse();
    }

    private static int status(AccountBrowser browser, MockHttpServletRequestBuilder request) throws Exception {
        return send(browser, request).getStatus();
    }

    private static JsonNode json(MockHttpServletResponse response) throws Exception {
        return JsonMapper.builder().build().readTree(response.getContentAsString());
    }

    private static void assertProblem(MockHttpServletResponse response, int status, String type) throws Exception {
        assertThat(response.getStatus()).isEqualTo(status);
        assertThat(json(response).get("type").asString()).isEqualTo(type);
    }

    private void assertDeletionEvent(
        CapturedOutput output,
        String event,
        String name,
        String request,
        Instant deadline) {
        assertThat(StructuredEvents.named(output, event)).singleElement().satisfies(logged -> {
            assertThat(logged.at("/entity/id").asString()).isEqualTo(accountId(name).toString());
            assertThat(logged.at("/deletion/request_id").asString()).isEqualTo(request);
            assertThat(logged.at("/deletion/purge_after").asString()).isEqualTo(deadline.toString());
            assertThat(logged.at("/operation/id").asString()).isNotBlank();
        });
    }

    // pg_locks shows live locks, while pg_stat_activity keeps its first answer for the rest of the transaction.
    private void waitUntilAnotherConnectionWaitsForLock() {
        await().atMost(Duration.ofSeconds(10))
            .pollInSameThread()
            .until(() -> jdbc.queryForObject("select count(*) from pg_locks where not granted", Integer.class) > 0);
    }

    private int idleTimeout(AccountBrowser browser) {
        return jdbc.queryForObject(
            "select max_inactive_interval from spring_session where session_id = ?",
            Integer.class,
            browser.sessionId());
    }

    private UUID accountId(String name) {
        return jdbc.queryForObject("select id from users where username = ?", UUID.class, name);
    }

    private UUID requestId(String name) {
        return jdbc.queryForObject("select deletion_request_id from users where username = ?", UUID.class, name);
    }

    private long credentialVersion(String name) {
        return jdbc.queryForObject("select credential_version from users where username = ?", Long.class, name);
    }

    private Instant deadline(String name) {
        return jdbc.queryForObject("select purge_after from users where username = ?", OffsetDateTime.class, name)
            .toInstant();
    }

    private List<String> journal(String name) {
        return jdbc.queryForList(
            "select event from account_deletions where user_id = ? order by id",
            String.class,
            accountId(name));
    }

    private List<Instant> journalDeadlines(String name) {
        return jdbc
            .queryForList(
                "select purge_after from account_deletions where user_id = ? order by id",
                OffsetDateTime.class,
                accountId(name))
            .stream()
            .map(OffsetDateTime::toInstant)
            .toList();
    }

    private static String username() {
        return UUID.randomUUID().toString().replace("-", "");
    }
}
