package com.revue.identity.application;

import static com.revue.identity.AccountBrowser.login;
import static com.revue.identity.AccountBrowser.signup;
import static com.revue.identity.AccountFixtures.PASSWORD;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountBrowser;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.assertj.core.util.Throwables;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.postgresql.util.PSQLException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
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

/** Runs a real server, because only then does the session cookie get the lifetime that production sends. */
@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT, properties = "revue.content.publish=false")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class PasswordChangeHttpTests {
    private static final int THIRTY_DAYS_IN_SECONDS = 2_592_000;
    private static final int SEVEN_DAYS_IN_SECONDS = 604_800;
    private static final String NEW_PASSWORD = "sampaguita garland";
    private static final String RIVAL_PASSWORD = "jeepney by the sea";

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private PlatformTransactionManager transactions;
    @Autowired
    private OperatorPasswordReset passwordReset;
    @Autowired
    private AuthenticationAdmission admission;
    @Autowired
    private DeletionCommit deletion;
    @MockitoSpyBean
    private AccountQueries accounts;
    @MockitoSpyBean
    private AccountSession session;
    @MockitoSpyBean
    private PasswordHasher hasher;

    @Test
    void changeKeepsThisDeviceSignedInAndSignsOutTheOthers() throws Exception {
        String name = username();
        final AccountBrowser phone = signedUp(name, PASSWORD);
        final AccountBrowser laptop = signedIn(name, PASSWORD);
        jdbc.update(
            "update spring_session set max_inactive_interval = ? where session_id = ?",
            SEVEN_DAYS_IN_SECONDS,
            phone.sessionId());
        phone.csrf();
        final String sessionBefore = phone.sessionId();

        var answer = send(phone, change(PASSWORD, NEW_PASSWORD));

        assertThat(answer.getStatus()).isEqualTo(204);
        assertThat(answer.getHeader("Cache-Control")).contains("no-store", "private");
        assertThat(answer.getCookie("SESSION").getMaxAge()).isEqualTo(THIRTY_DAYS_IN_SECONDS);
        assertThat(phone.sessionId()).isNotEqualTo(sessionBefore);
        assertThat(phone.cookies).doesNotContainKey("XSRF-TOKEN");
        assertThat(idleTimeout(phone)).isEqualTo(THIRTY_DAYS_IN_SECONDS);
        assertThat(status(phone, get("/api/v1/me"))).isEqualTo(200);
        assertThat(status(laptop, get("/api/v1/me"))).isEqualTo(401);
        assertThat(signInStatus(name, PASSWORD)).isEqualTo(401);
        assertThat(signInStatus(name, NEW_PASSWORD)).isEqualTo(200);
    }

    @Test
    void readFromAnotherTabDuringTheChangeKeepsThisDeviceSignedIn() throws Exception {
        AccountBrowser browser = signedUp(username(), PASSWORD);
        browser.csrf();
        AccountBrowser otherTab = new AccountBrowser(mvc);
        otherTab.cookies.putAll(browser.cookies);
        try (var tabs = Executors.newSingleThreadExecutor()) {
            doAnswer(invocation -> {
                assertThat(tabs.submit(() -> status(otherTab, get("/api/v1/me"))).get()).isEqualTo(401);
                return invocation.callRealMethod();
            }).when(session).establish(any());

            assertThat(status(browser, change(PASSWORD, NEW_PASSWORD))).isEqualTo(204);
        }

        assertThat(status(browser, get("/api/v1/me"))).isEqualTo(200);
    }

    @Test
    void sixCharacterPasswordsCanBeChanged() throws Exception {
        String sixCharacters = "kanjii";
        String name = username();
        signedUp(name, PASSWORD);
        jdbc.update(
            "update users set password_hash = ? where username = ?",
            hasher.encode(sixCharacters).value(),
            name);
        AccountBrowser browser = signedIn(name, sixCharacters);
        browser.csrf();

        assertThat(status(browser, change(sixCharacters, NEW_PASSWORD))).isEqualTo(204);

        assertThat(signInStatus(name, sixCharacters)).isEqualTo(401);
        assertThat(signInStatus(name, NEW_PASSWORD)).isEqualTo(200);
    }

    @ParameterizedTest
    @CsvSource({"kanjii7, Use a password of 8–64 characters",
        "01/15/2004, Numbers alone are easy to guess. Add a word.",
        "MahalKita, That password is too common. Add a word or two.",
        PASSWORD + ", That’s your current password. Choose a different one."})
    void refusedNewPasswordsSayWhyAndChangeNothing(String refused, String reason) throws Exception {
        String name = username();
        AccountBrowser browser = signedUp(name, PASSWORD);
        browser.csrf();

        var answer = send(browser, change(PASSWORD, refused));

        assertProblem(answer, 400, "/problems/password-not-accepted");
        assertThat(json(answer).get("detail").asString()).isEqualTo(reason);
        assertThat(credentialVersion(name)).isZero();
        assertThat(status(browser, get("/api/v1/me"))).isEqualTo(200);
    }

    @Test
    void ruleIsCheckedBeforeTheCurrentPasswordAndSamenessAfterIt(CapturedOutput output) throws Exception {
        AccountBrowser browser = signedUp(username(), PASSWORD);
        browser.csrf();
        jdbc.update("delete from authentication_attempts");

        assertProblem(send(browser, change("wrongpass", "kanjii7")), 400, "/problems/password-not-accepted");
        assertThat(countedTries()).isEmpty();
        assertProblem(send(browser, change(NEW_PASSWORD, NEW_PASSWORD)), 400, "/problems/wrong-password");

        assertThat(countedTries()).containsExactly(1);
        assertThat(StructuredEvents.named(output, "account.password_change"))
            .extracting(event -> event.at("/event/reason").asString())
            .containsExactly("password_not_accepted", "wrong_password");
    }

    @Test
    void oneChangeCountsAsOneTryAndHashesTheNewPasswordUnderItsPermit() throws Exception {
        AccountBrowser browser = signedUp(username(), PASSWORD);
        browser.csrf();
        jdbc.update("delete from authentication_attempts");
        doAnswer(invocation -> {
            assertThatThrownBy(this::borrowPermitForSomeoneElse).isInstanceOf(AccountProblem.class);
            return invocation.callRealMethod();
        }).when(hasher).encode(anyString());

        assertThat(status(browser, change(PASSWORD, NEW_PASSWORD))).isEqualTo(204);

        assertThat(countedTries()).containsExactly(1);
    }

    @Test
    void deletionRequestedBeforeThePasswordCheckStopsTheChange() throws Exception {
        String name = username();
        AccountBrowser browser = signedUp(name, PASSWORD);
        browser.csrf();
        UUID account = accountId(name);
        doAnswer(invocation -> {
            deletion.schedule(account, 0);
            return invocation.callRealMethod();
        }).doCallRealMethod().when(accounts).byUsername(any());

        assertThat(status(browser, change(PASSWORD, NEW_PASSWORD))).isEqualTo(401);

        assertThat(credentialVersion(name)).isEqualTo(1);
        assertThat(signInStatus(name, PASSWORD)).isEqualTo(409);
    }

    @Test
    void wrongPasswordKeepsTheSessionAndSharesTheSignInLimit() throws Exception {
        String name = username();
        AccountBrowser browser = signedUp(name, PASSWORD);
        browser.csrf();
        jdbc.update("delete from authentication_attempts");

        assertProblem(send(browser, change("wrongpass", NEW_PASSWORD)), 400, "/problems/wrong-password");
        assertThat(status(browser, get("/api/v1/me"))).isEqualTo(200);
        for (int attempt = 0; attempt < 9; attempt++) {
            admission.enter(name).close();
        }
        var limited = send(browser, change(PASSWORD, NEW_PASSWORD));

        assertThat(limited.getStatus()).isEqualTo(429);
        assertThat(limited.getHeader("Retry-After")).isEqualTo("60");
        assertThat(signInStatus(name, PASSWORD)).isEqualTo(429);
        assertThat(credentialVersion(name)).isZero();
    }

    @Test
    @Timeout(60)
    void changeThatLosesToDeletionRequestIsRefused(CapturedOutput output) throws Exception {
        String name = username();
        AccountBrowser leaving = signedUp(name, PASSWORD);
        leaving.csrf();
        AccountBrowser changing = signedIn(name, PASSWORD);
        changing.csrf();

        var answers = inOrder(
            name,
            () -> status(leaving, requestDeletion()),
            () -> status(changing, change(PASSWORD, NEW_PASSWORD)));

        assertThat(answers).extracting(Future::resultNow).containsExactly(202, 401);
        assertThat(credentialVersion(name)).isEqualTo(1);
        assertThat(status(changing, get("/api/v1/me"))).isEqualTo(401);
        assertThat(signInStatus(name, NEW_PASSWORD)).isEqualTo(401);
        assertThat(signInStatus(name, PASSWORD)).isEqualTo(409);
        assertThat(StructuredEvents.named(output, "account.password_changed")).isEmpty();
    }

    @Test
    @Timeout(60)
    void deletionRequestThatLosesToTheChangeIsRefused(CapturedOutput output) throws Exception {
        String name = username();
        AccountBrowser leaving = signedUp(name, PASSWORD);
        leaving.csrf();
        AccountBrowser changing = signedIn(name, PASSWORD);
        changing.csrf();

        var answers = inOrder(
            name,
            () -> status(changing, change(PASSWORD, NEW_PASSWORD)),
            () -> status(leaving, requestDeletion()));

        assertThat(answers).extracting(Future::resultNow).containsExactly(204, 401);
        assertThat(credentialVersion(name)).isEqualTo(1);
        assertThat(status(changing, get("/api/v1/me"))).isEqualTo(200);
        assertThat(signInStatus(name, NEW_PASSWORD)).isEqualTo(200);
        assertThat(StructuredEvents.named(output, "account.deletion_scheduled")).isEmpty();
    }

    @Test
    @Timeout(60)
    void changeThatLosesToAnOperatorResetIsRefused(CapturedOutput output) throws Exception {
        String name = username();
        AccountBrowser changing = signedUp(name, PASSWORD);
        changing.csrf();

        var answers = inOrder(
            name,
            () -> resetByOperator(name),
            () -> status(changing, change(PASSWORD, NEW_PASSWORD)));

        assertThat(answers).extracting(Future::resultNow).containsExactly(0, 401);
        assertThat(credentialVersion(name)).isEqualTo(1);
        assertThat(status(changing, get("/api/v1/me"))).isEqualTo(401);
        assertThat(signInStatus(name, NEW_PASSWORD)).isEqualTo(401);
        assertThat(signInStatus(name, RIVAL_PASSWORD)).isEqualTo(200);
        assertThat(StructuredEvents.named(output, "account.password_reset")).hasSize(1);
        assertThat(StructuredEvents.named(output, "account.password_changed")).isEmpty();
    }

    @Test
    @Timeout(60)
    void operatorResetThatLosesToTheChangeIsRefused(CapturedOutput output) throws Exception {
        String name = username();
        AccountBrowser changing = signedUp(name, PASSWORD);
        changing.csrf();

        var answers = inOrder(
            name,
            () -> status(changing, change(PASSWORD, NEW_PASSWORD)),
            () -> resetByOperator(name));

        assertThat(answers.getFirst().resultNow()).isEqualTo(204);
        assertThat(answers.getLast().exceptionNow()).isInstanceOf(IllegalStateException.class);
        assertThat(credentialVersion(name)).isEqualTo(1);
        assertThat(signInStatus(name, RIVAL_PASSWORD)).isEqualTo(401);
        assertThat(signInStatus(name, NEW_PASSWORD)).isEqualTo(200);
        assertThat(StructuredEvents.named(output, "account.password_reset")).isEmpty();
    }

    @Test
    @Timeout(60)
    void onlyOneOfTwoChangesWins(CapturedOutput output) throws Exception {
        String name = username();
        AccountBrowser phone = signedUp(name, PASSWORD);
        phone.csrf();
        AccountBrowser laptop = signedIn(name, PASSWORD);
        laptop.csrf();

        var answers = inOrder(
            name,
            () -> status(phone, change(PASSWORD, RIVAL_PASSWORD)),
            () -> status(laptop, change(PASSWORD, NEW_PASSWORD)));

        assertThat(answers).extracting(Future::resultNow).containsExactly(204, 401);
        assertThat(credentialVersion(name)).isEqualTo(1);
        assertThat(status(phone, get("/api/v1/me"))).isEqualTo(200);
        assertThat(status(laptop, get("/api/v1/me"))).isEqualTo(401);
        assertThat(signInStatus(name, NEW_PASSWORD)).isEqualTo(401);
        assertThat(signInStatus(name, RIVAL_PASSWORD)).isEqualTo(200);
        assertThat(StructuredEvents.named(output, "account.password_changed")).hasSize(1);
    }

    @Test
    void failedSaveChangesNothingAndHidesBothPasswords(CapturedOutput output) throws Exception {
        String name = username();
        AccountBrowser browser = signedUp(name, PASSWORD);
        browser.csrf();
        jdbc.execute(
            "alter table users add constraint refuse_change check (id <> '" + accountId(name)
                + "' or credential_version = 0) not valid");
        Throwable failure;
        try {
            failure = catchThrowable(() -> browser.send(change(PASSWORD, NEW_PASSWORD)));
        } finally {
            jdbc.execute("alter table users drop constraint refuse_change");
        }

        assertThat(failure).hasRootCauseInstanceOf(PSQLException.class);
        assertThat(Throwables.getStackTrace(failure)).doesNotContain(PASSWORD, NEW_PASSWORD);
        assertThat(output.getOut()).doesNotContain(PASSWORD, NEW_PASSWORD);
        assertThat(status(browser, get("/api/v1/me"))).isEqualTo(200);
        assertThat(signInStatus(name, PASSWORD)).isEqualTo(200);
        assertThat(StructuredEvents.named(output, "account.password_changed")).isEmpty();
        assertThat(StructuredEvents.named(output, "account.password_change")).singleElement()
            .satisfies(event -> assertThat(event.at("/event/outcome").asString()).isEqualTo("failure"));
    }

    @Test
    void failedSessionSaveKeepsTheNewPasswordAndEndsThisSession(CapturedOutput output) throws Exception {
        String name = username();
        AccountBrowser browser = signedUp(name, PASSWORD);
        browser.csrf();
        jdbc.execute(
            "alter table spring_session add constraint refuse_session check (principal_name is null) not valid");
        Throwable failure;
        try {
            failure = catchThrowable(() -> browser.send(change(PASSWORD, NEW_PASSWORD)));
        } finally {
            jdbc.execute("alter table spring_session drop constraint refuse_session");
        }

        assertThat(failure).hasRootCauseInstanceOf(PSQLException.class);
        assertThat(status(browser, get("/api/v1/me"))).isEqualTo(401);
        assertThat(signInStatus(name, PASSWORD)).isEqualTo(401);
        assertThat(signInStatus(name, NEW_PASSWORD)).isEqualTo(200);
        assertThat(StructuredEvents.named(output, "account.password_changed")).hasSize(1);
        assertThat(StructuredEvents.named(output, "account.password_change")).singleElement()
            .satisfies(event -> assertThat(event.at("/event/outcome").asString()).isEqualTo("failure"));
    }

    @Test
    void changeIsLoggedOnceWithTheAccountAndNeitherPasswordIsKept(CapturedOutput output) throws Exception {
        String current = "current-password-sentinel";
        String replacement = "replacement-password-sentinel";
        String name = username();
        AccountBrowser browser = signedUp(name, current);
        browser.csrf();

        var refused = send(browser, change(replacement, current));
        assertThat(refused.getContentAsString()).doesNotContain(current, replacement);
        assertThat(status(browser, change(current, replacement))).isEqualTo(204);

        var changed = StructuredEvents.named(output, "account.password_changed");
        assertThat(changed).singleElement().satisfies(event -> {
            assertThat(event.at("/event/outcome").asString()).isEqualTo("success");
            assertThat(event.at("/entity/id").asString()).isEqualTo(accountId(name).toString());
            assertThat(event.at("/state/from").asLong()).isZero();
            assertThat(event.at("/state/to").asLong()).isEqualTo(1);
        });
        var succeeded = StructuredEvents.named(output, "account.password_change").getLast();
        assertThat(succeeded.at("/event/outcome").asString()).isEqualTo("success");
        assertThat(succeeded.at("/operation/id").asString()).isNotBlank()
            .isEqualTo(changed.getFirst().at("/operation/id").asString());
        assertThat(StructuredEvents.named(output, "account.password_reset")).isEmpty();
        assertThat(output.getOut()).doesNotContain(current, replacement);
        assertThat(tablesHolding("LEARNER")).contains("spring_session_attributes");
        assertThat(tablesHolding(current)).isEmpty();
        assertThat(tablesHolding(replacement)).isEmpty();
    }

    @Test
    void changeNeedsFormTokenTheLearnerThePageWasOpenedForAndSmallForm(CapturedOutput output) throws Exception {
        AccountBrowser guest = new AccountBrowser(mvc);
        guest.csrf();
        assertThat(status(guest, change(PASSWORD, NEW_PASSWORD))).isEqualTo(401);
        String name = username();
        AccountBrowser browser = signedUp(name, PASSWORD);
        browser.csrf();
        var formToken = browser.cookies.remove("XSRF-TOKEN");

        assertThat(status(browser, change(PASSWORD, NEW_PASSWORD))).isEqualTo(403);
        browser.cookies.put("XSRF-TOKEN", formToken);
        assertThat(status(browser, change(PASSWORD, NEW_PASSWORD).header("X-Revue-Learner", "someone"))).isEqualTo(403);
        assertThat(status(browser, change(PASSWORD, NEW_PASSWORD).content("x".repeat(9000)))).isEqualTo(413);

        assertThat(credentialVersion(name)).isZero();
        assertThat(StructuredEvents.named(output, "account.password_change"))
            .extracting(event -> event.at("/event/reason").asString())
            .containsExactly(
                "authentication_required_or_rejected",
                "access_denied",
                "learner_mismatch",
                "request_too_large");
        assertThat(StructuredEvents.named(output, "auth.access_denied")).isEmpty();
    }

    /**
     * Holds the account until both callers wait for it with their password checks done. PostgreSQL then lets the first
     * one go first.
     */
    private List<Future<Integer>> inOrder(String name, Callable<Integer> first, Callable<Integer> second) {
        try (var callers = Executors.newFixedThreadPool(2)) {
            return new TransactionTemplate(transactions).execute(_ -> {
                jdbc.queryForObject("select id from users where username = ? for update", UUID.class, name);
                var winner = callers.submit(first);
                waitUntilConnectionsWaitForLocks(1);
                var loser = callers.submit(second);
                waitUntilConnectionsWaitForLocks(2);
                return List.of(winner, loser);
            });
        }
    }

    // pg_locks shows live locks, while pg_stat_activity keeps its first answer for the rest of the transaction.
    private void waitUntilConnectionsWaitForLocks(int connections) {
        await().atMost(Duration.ofSeconds(10))
            .pollInSameThread()
            .until(
                () -> jdbc
                    .queryForObject("select count(*) from pg_locks where not granted", Integer.class) == connections);
    }

    private void borrowPermitForSomeoneElse() {
        admission.enter("someone else").close();
    }

    private int resetByOperator(String name) {
        passwordReset.reset(name, RIVAL_PASSWORD);
        return 0;
    }

    private AccountBrowser signedUp(String name, String password) throws Exception {
        var browser = new AccountBrowser(mvc);
        browser.invite();
        assertThat(status(browser, signup(name, password))).isEqualTo(200);
        return browser;
    }

    private AccountBrowser signedIn(String name, String password) throws Exception {
        var browser = new AccountBrowser(mvc);
        browser.csrf();
        assertThat(status(browser, login(name, password))).isEqualTo(200);
        return browser;
    }

    private int signInStatus(String name, String password) throws Exception {
        var browser = new AccountBrowser(mvc);
        browser.csrf();
        return status(browser, login(name, password));
    }

    private static MockHttpServletRequestBuilder change(String currentPassword, String newPassword) {
        return post("/api/v1/me/password").contentType("application/x-www-form-urlencoded")
            .param("currentPassword", currentPassword)
            .param("newPassword", newPassword);
    }

    private static MockHttpServletRequestBuilder requestDeletion() {
        return post("/api/v1/me/deletion").contentType("application/x-www-form-urlencoded").param("password", PASSWORD);
    }

    private static MockHttpServletResponse send(AccountBrowser browser, MockHttpServletRequestBuilder request)
        throws Exception {
        return browser.send(request).getResponse();
    }

    private static int status(AccountBrowser browser, MockHttpServletRequestBuilder request) throws Exception {
        return send(browser, request).getStatus();
    }

    private static JsonNode json(MockHttpServletResponse response) {
        return JsonMapper.builder().build().readTree(response.getContentAsByteArray());
    }

    private static void assertProblem(MockHttpServletResponse response, int status, String type) {
        assertThat(response.getStatus()).isEqualTo(status);
        assertThat(json(response).get("type").asString()).isEqualTo(type);
    }

    private List<Integer> countedTries() {
        return jdbc.queryForList("select attempts from authentication_attempts", Integer.class);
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

    private long credentialVersion(String name) {
        return jdbc.queryForObject("select credential_version from users where username = ?", Long.class, name);
    }

    /** Session attributes are bytes, which PostgreSQL prints as hexadecimal. */
    private List<String> tablesHolding(String text) {
        String hexadecimal = HexFormat.of().formatHex(text.getBytes(StandardCharsets.UTF_8));
        return jdbc
            .queryForList(
                "select quote_ident(table_name) from information_schema.tables "
                    + "where table_schema = 'public' and table_type = 'BASE TABLE'",
                String.class)
            .stream()
            .filter(
                table -> jdbc.queryForObject(
                    "select exists (select 1 from " + table
                        + " saved where strpos(saved::text, ?) > 0 or strpos(saved::text, ?) > 0)",
                    Boolean.class,
                    text,
                    hexadecimal))
            .toList();
    }

    private static String username() {
        return UUID.randomUUID().toString().replace("-", "");
    }
}
