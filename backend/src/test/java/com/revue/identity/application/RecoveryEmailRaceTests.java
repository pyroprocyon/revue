package com.revue.identity.application;

import static com.revue.identity.AccountFixtures.PASSWORD;
import static com.revue.identity.EmailLearner.json;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.EmailLearner;
import com.revue.identity.EmailTestConfiguration;
import com.revue.identity.EmailTestConfiguration.AdjustableClock;
import com.revue.identity.FakeResend;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Requests that change one account, one address or the last code of the day at the same time. */
@Timeout(60)
@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(properties = "revue.content.publish=false")
@AutoConfigureMockMvc
@Import({TestcontainersConfiguration.class, EmailTestConfiguration.class})
class RecoveryEmailRaceTests {
    private static final String NEW_PASSWORD = "sampaguita garland";

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private PlatformTransactionManager transactions;
    @Autowired
    private FakeResend resend;
    @Autowired
    private AdjustableClock clock;

    @BeforeEach
    void startWithoutCodes() {
        jdbc.update("delete from auth_challenges");
        clock.startNextDayAtTenUtc();
    }

    @Test
    void onlyOneOfTwoConfirmsSentTogetherWins(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = ana.address("ana");
        String code = proposed(ana, address);
        var laptop = ana.onAnotherDevice();

        var answers = inOrder(lockAccount(ana), () -> ana.confirm(code), () -> laptop.confirm(code));

        assertThat(answers).extracting(RecoveryEmailRaceTests::outcome)
            .containsExactly("200", "400 /problems/code-ended");
        assertThat(ana.state()).isEqualTo(address + "/none");
        assertThat(StructuredEvents.named(output, "account.email_changed")).hasSize(1);
    }

    @Test
    void confirmThatLosesToApasswordChangeIsRefused(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String code = proposed(ana, ana.address("ana"));
        var laptop = ana.onAnotherDevice();

        var answers = inOrder(lockAccount(ana), () -> laptop.changePassword(NEW_PASSWORD), () -> ana.confirm(code));

        assertThat(answers).extracting(RecoveryEmailRaceTests::outcome).containsExactly("204", "401");
        assertThat(savedAddress(ana)).isNull();
        assertThat(StructuredEvents.named(output, "account.email_changed")).isEmpty();
    }

    @Test
    void passwordChangeAfterTheConfirmTellsTheNewAddress() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = ana.address("ana");
        String code = proposed(ana, address);
        var laptop = ana.onAnotherDevice();

        var answers = inOrder(lockAccount(ana), () -> ana.confirm(code), () -> laptop.changePassword(NEW_PASSWORD));

        assertThat(answers).extracting(RecoveryEmailRaceTests::outcome).containsExactly("200", "204");
        assertThat(savedAddress(ana)).isEqualTo(address);
        assertThat(resend.awaitEmail(address, 2).subject()).isEqualTo("Your Revue password was changed");
    }

    @Test
    void confirmThatLosesToAdeletionRequestIsRefused() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String code = proposed(ana, ana.address("ana"));
        var laptop = ana.onAnotherDevice();

        var answers = inOrder(lockAccount(ana), laptop::requestDeletion, () -> ana.confirm(code));

        assertThat(answers).extracting(RecoveryEmailRaceTests::outcome).containsExactly("202", "401");
        assertThat(savedAddress(ana)).isNull();
    }

    @Test
    void deletionRequestAfterTheConfirmStillEndsTheSession() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = ana.address("ana");
        String code = proposed(ana, address);
        var laptop = ana.onAnotherDevice();

        var answers = inOrder(lockAccount(ana), () -> ana.confirm(code), laptop::requestDeletion);

        assertThat(answers).extracting(RecoveryEmailRaceTests::outcome).containsExactly("200", "202");
        assertThat(savedAddress(ana)).isEqualTo(address);
        assertThat(ana.send(get("/api/v1/me/email")).getStatus()).isEqualTo(401);
    }

    @Test
    void removalThatLosesToApasswordChangeKeepsTheAddress() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = ana.address("ana");
        ana.confirm(proposed(ana, address));
        var laptop = ana.onAnotherDevice();

        var answers = inOrder(lockAccount(ana), () -> laptop.changePassword(NEW_PASSWORD), () -> ana.remove(PASSWORD));

        assertThat(answers).extracting(RecoveryEmailRaceTests::outcome).containsExactly("204", "401");
        assertThat(savedAddress(ana)).isEqualTo(address);
    }

    @Test
    void onlyOneOfTwoAccountsConfirmsTheSameAddress() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        var ben = EmailLearner.signedUp(mvc);
        String shared = ana.address("shared");
        final String codeForAna = proposed(ana, shared);
        clock.advance(Duration.ofSeconds(61));
        ben.propose(shared);
        final String codeForBen = resend.awaitEmail(shared, 2).code();
        Runnable lockBoth = () -> jdbc.queryForList(
            "select id from users where username in (?, ?) order by id for update",
            UUID.class,
            ana.name,
            ben.name);

        var answers = inOrder(lockBoth, () -> ana.confirm(codeForAna), () -> ben.confirm(codeForBen));

        assertThat(answers).extracting(RecoveryEmailRaceTests::outcome)
            .containsExactlyInAnyOrder("200", "409 /problems/email-in-use");
        assertThat(jdbc.queryForObject("select count(*) from users where email = ?", Integer.class, shared)).isOne();
    }

    @Test
    void twoLearnersCannotBothTakeTheLastCodeOfTheDay() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        var ben = EmailLearner.signedUp(mvc);
        makeCodesOfOtherLearners(59);

        var answers = inOrder(
            this::lockCodeUsage,
            () -> ana.propose(ana.address("ana")),
            () -> ben.propose(ben.address("ben")));

        assertThat(answers).extracting(RecoveryEmailRaceTests::outcome)
            .containsExactlyInAnyOrder("202", "429 /problems/email-limit-reached");
        assertThat(jdbc.queryForObject("select count(*) from auth_challenges", Integer.class)).isEqualTo(60);
    }

    @Test
    void newCodeGivesUpWhenAnotherOneIsStuck() throws Exception {
        var ana = EmailLearner.signedUp(mvc);

        new TransactionTemplate(transactions).executeWithoutResult(_ -> {
            lockCodeUsage();
            assertThatThrownBy(() -> CompletableFuture.supplyAsync(() -> proposal(ana)).get(20, TimeUnit.SECONDS))
                .hasRootCauseInstanceOf(PSQLException.class)
                .hasStackTraceContaining("canceling statement due to user request");
        });

        assertThat(ana.state()).isEqualTo("none/none");
    }

    @Test
    void triesSentTogetherNeverShareOne() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String code = proposed(ana, ana.address("ana"));
        String wrong = code.equals("00000000") ? "00000001" : "00000000";
        var devices = List.of(ana, ana.onAnotherDevice(), ana.onAnotherDevice(), ana.onAnotherDevice());
        var answers = new ArrayList<Future<MockHttpServletResponse>>();
        try (var callers = Executors.newFixedThreadPool(4)) {
            new TransactionTemplate(transactions).executeWithoutResult(_ -> {
                jdbc.queryForList("select id from auth_challenges for update", UUID.class);
                for (var device : devices) {
                    answers.add(callers.submit(() -> device.confirm(wrong)));
                }
                waitUntilConnectionsWaitForLocks(4);
            });
        }

        assertThat(answers).extracting(RecoveryEmailRaceTests::outcome).containsOnly("400 /problems/code-not-accepted");
        assertThat(jdbc.queryForObject("select failed_attempts from auth_challenges", Integer.class)).isEqualTo(4);
    }

    /** Holds what both callers need until both wait for it. PostgreSQL then lets the first one go first. */
    private List<Future<MockHttpServletResponse>> inOrder(
        Runnable lock,
        Callable<MockHttpServletResponse> first,
        Callable<MockHttpServletResponse> second) {
        try (var callers = Executors.newFixedThreadPool(2)) {
            return new TransactionTemplate(transactions).execute(_ -> {
                lock.run();
                var winner = callers.submit(first);
                waitUntilConnectionsWaitForLocks(1);
                var loser = callers.submit(second);
                waitUntilConnectionsWaitForLocks(2);
                return List.of(winner, loser);
            });
        }
    }

    private Runnable lockAccount(EmailLearner learner) {
        return () -> jdbc
            .queryForObject("select id from users where username = ? for update", UUID.class, learner.name);
    }

    private void lockCodeUsage() {
        jdbc.queryForList("select pg_advisory_xact_lock(1919252085, 2)");
    }

    // pg_locks shows live locks, while pg_stat_activity keeps its first answer for the rest of the transaction.
    private void waitUntilConnectionsWaitForLocks(int connections) {
        await().atMost(Duration.ofSeconds(10))
            .pollInSameThread()
            .until(
                () -> jdbc
                    .queryForObject("select count(*) from pg_locks where not granted", Integer.class) == connections);
    }

    private String proposed(EmailLearner learner, String address) throws Exception {
        assertThat(learner.propose(address).getStatus()).isEqualTo(202);
        return resend.awaitEmail(address, 1).code();
    }

    private String savedAddress(EmailLearner learner) {
        return jdbc.queryForObject("select email from users where username = ?", String.class, learner.name);
    }

    private void makeCodesOfOtherLearners(int count) throws Exception {
        String other = EmailLearner.signedUp(mvc).name;
        jdbc.update("""
            insert into auth_challenges
                (id, user_id, purpose, email, token_hash, credential_version, created_at, expires_at, consumed_at)
            select gen_random_uuid(), users.id, 'VERIFY_EMAIL', 'other' || n || '@example.com',
                encode(sha256(gen_random_uuid()::text::bytea), 'hex'), 0, ?, ?, ?
            from users, generate_series(1, ?) n where username = ?
            """, databaseNow(), databaseNow().plusDays(1), databaseNow(), count, other);
    }

    private OffsetDateTime databaseNow() {
        return clock.instant().atOffset(ZoneOffset.UTC);
    }

    private static MockHttpServletResponse proposal(EmailLearner learner) {
        try {
            return learner.propose(learner.address("ana"));
        } catch (Exception failure) {
            throw new CompletionException(failure);
        }
    }

    private static String outcome(Future<MockHttpServletResponse> answer) {
        var response = answer.resultNow();
        int status = response.getStatus();
        boolean hasProblem = status >= 400 && response.getContentAsByteArray().length > 0;
        return hasProblem
            ? (status + " " + json(response).path("type").asString("")).strip()
            : Integer.toString(status);
    }
}
