package com.revue.identity.application;

import static com.revue.identity.AccountFixtures.PASSWORD;
import static com.revue.identity.EmailLearner.json;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountBrowser;
import com.revue.identity.EmailLearner;
import com.revue.identity.EmailTestConfiguration;
import com.revue.identity.EmailTestConfiguration.AdjustableClock;
import com.revue.identity.FakeResend;
import com.zaxxer.hikari.HikariDataSource;
import io.micrometer.core.instrument.MeterRegistry;
import java.sql.Connection;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import javax.sql.DataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;

@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(properties = "revue.content.publish=false")
@AutoConfigureMockMvc
@Import({TestcontainersConfiguration.class, EmailTestConfiguration.class})
class RecoveryEmailHttpTests {
    private static final Duration MORE_THAN_A_MINUTE = Duration.ofSeconds(61);
    private static final String SECONDS_FROM_TEN_TO_MIDNIGHT = "50400";

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private DataSource dataSource;
    @Autowired
    private MeterRegistry metrics;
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
    void learnerAddsAnAddressAndConfirmsItWithTheEmailedCode() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = ana.address("Ana.Study");
        String canonical = address.toLowerCase();
        assertThat(ana.state()).isEqualTo("none/none");

        var proposed = ana.propose("  " + address + " ");

        assertThat(proposed.getStatus()).isEqualTo(202);
        assertThat(proposed.getHeader("Cache-Control")).contains("no-store", "private");
        assertThat(ana.state()).isEqualTo("none/" + canonical);
        var email = resend.awaitEmail(canonical, 1);
        assertThat(storedCodes(ana)).singleElement()
            .satisfies(stored -> assertThat(stored).doesNotContain(email.code()));

        var confirmed = ana.confirm(email.code());

        assertThat(confirmed.getStatus()).isEqualTo(200);
        assertThat(json(confirmed).propertyNames()).containsExactly("available", "verified", "waiting");
        assertThat(json(confirmed).get("available").asBoolean()).isTrue();
        assertThat(json(confirmed).get("verified").asString()).isEqualTo(canonical);
        assertThat(json(confirmed).get("waiting").isNull()).isTrue();
        assertThat(ana.state()).isEqualTo(canonical + "/none");
        assertThat(
            jdbc.queryForObject(
                "select email_verified_at from users where username = ?",
                OffsetDateTime.class,
                ana.name).toInstant())
            .isEqualTo(clock.instant());
        assertProblem(ana.confirm(email.code()), 400, "/problems/code-ended");
    }

    @Test
    void afterFiveWrongTriesTheRightCodeFailsUntilAnewOneIsSent() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = ana.address("ana");
        ana.propose(address);
        String code = resend.awaitEmail(address, 1).code();

        for (int wrongTry = 1; wrongTry <= 4; wrongTry++) {
            assertProblem(ana.confirm(otherThan(code)), 400, "/problems/code-not-accepted");
        }
        assertProblem(ana.confirm(otherThan(code)), 400, "/problems/code-ended");
        assertProblem(ana.confirm(code), 400, "/problems/code-ended");

        assertThat(ana.state()).isEqualTo("none/" + address);
        clock.advance(MORE_THAN_A_MINUTE);
        assertThat(ana.resend().getStatus()).isEqualTo(202);
        assertThat(ana.confirm(resend.awaitEmail(address, 2).code()).getStatus()).isEqualTo(200);
    }

    @Test
    void rightCodeStillWorksAsTheFifthTry() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = ana.address("ana");
        ana.propose(address);
        String code = resend.awaitEmail(address, 1).code();
        for (int wrongTry = 1; wrongTry <= 4; wrongTry++) {
            ana.confirm(otherThan(code));
        }

        assertThat(ana.confirm(code).getStatus()).isEqualTo(200);
    }

    @Test
    void newerCodeEndsTheOlderOneAndA24HourOldCodeEndsByItself() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = ana.address("ana");
        ana.propose(address);
        final String older = resend.awaitEmail(address, 1).code();
        clock.advance(MORE_THAN_A_MINUTE);
        ana.resend();
        final String newer = resend.awaitEmail(address, 2).code();

        assertThat(older).isNotEqualTo(newer);
        assertProblem(ana.confirm(older), 400, "/problems/code-not-accepted");
        clock.advance(Duration.ofHours(24));
        assertProblem(ana.confirm(newer), 400, "/problems/code-ended");
        assertThat(ana.state()).isEqualTo("none/" + address);
        assertThat(ana.resend().getStatus()).isEqualTo(202);
        clock.advance(Duration.ofHours(24).minusSeconds(1));
        assertThat(ana.confirm(resend.awaitEmail(address, 3).code()).getStatus()).isEqualTo(200);
    }

    @Test
    void withNothingWaitingConfirmAndResendSayThatTheCodeEnded() throws Exception {
        var ana = EmailLearner.signedUp(mvc);

        assertProblem(ana.confirm("12345678"), 400, "/problems/code-ended");
        assertProblem(ana.resend(), 400, "/problems/code-ended");
        assertThat(ana.cancel().getStatus()).isEqualTo(204);
        assertThat(ana.remove(PASSWORD).getStatus()).isEqualTo(204);
        assertThat(ana.state()).isEqualTo("none/none");
    }

    @Test
    void passwordChangeEndsTheWaitingAddressAndAnewCodeCanStillBeMade() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = ana.address("ana");
        ana.propose(address);
        final String unused = resend.awaitEmail(address, 1).code();
        String newPassword = "sampaguita garland";
        assertThat(ana.changePassword(newPassword).getStatus()).isEqualTo(204);

        assertThat(ana.state()).isEqualTo("none/none");
        assertProblem(ana.confirm(unused), 400, "/problems/code-ended");
        clock.advance(MORE_THAN_A_MINUTE);
        assertThat(ana.propose(newPassword, address).getStatus()).isEqualTo(202);
        assertThat(ana.confirm(resend.awaitEmail(address, 2).code()).getStatus()).isEqualTo(200);
    }

    @Test
    void replacingAnAddressKeepsTheOldOneUntilTheNewOneIsConfirmed(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String old = verified(ana, "old");
        String replacement = ana.address("new");
        final UUID resetCode = unusedResetCode(ana);

        assertThat(ana.propose(replacement).getStatus()).isEqualTo(202);
        assertThat(ana.state()).isEqualTo(old + "/" + replacement);
        assertThat(isUnused(resetCode)).isTrue();
        assertThat(ana.confirm(resend.awaitEmail(replacement, 1).code()).getStatus()).isEqualTo(200);

        assertThat(ana.state()).isEqualTo(replacement + "/none");
        assertThat(isUnused(resetCode)).as("a reset code sent to the old address").isFalse();
        assertThat(resend.awaitEmail(old, 2).subject()).isEqualTo("Your Revue recovery email was changed");
        assertThat(resend.sentTo(old).getLast().text()).doesNotContain(replacement);
        assertThat(StructuredEvents.named(output, "account.email_changed")).hasSize(2).allSatisfy(event -> {
            assertThat(event.at("/entity/id").asString()).isEqualTo(accountId(ana).toString());
            assertThat(event.at("/operation/id").asString()).isNotBlank();
        })
            .extracting(event -> event.at("/state/from").asString() + ">" + event.at("/state/to").asString())
            .containsExactly("none>verified", "verified>verified");
    }

    @Test
    void cancellingKeepsTheVerifiedAddressAndEndsTheCode() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String verified = verified(ana, "verified");
        String waiting = ana.address("waiting");
        ana.propose(waiting);
        String code = resend.awaitEmail(waiting, 1).code();

        assertThat(ana.cancel().getStatus()).isEqualTo(204);

        assertThat(ana.state()).isEqualTo(verified + "/none");
        assertProblem(ana.confirm(code), 400, "/problems/code-ended");
    }

    @Test
    void removingNeedsThePasswordTellsTheOldAddressAndLeavesAwaitingOne(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String verified = verified(ana, "verified");
        String waiting = ana.address("waiting");
        ana.propose(waiting);
        final UUID resetCode = unusedResetCode(ana);

        assertProblem(ana.remove("wrongpass"), 400, "/problems/wrong-password");
        assertThat(ana.state()).isEqualTo(verified + "/" + waiting);
        assertThat(ana.remove(PASSWORD).getStatus()).isEqualTo(204);

        assertThat(ana.state()).isEqualTo("none/" + waiting);
        assertThat(isUnused(resetCode)).isFalse();
        assertThat(resend.awaitEmail(verified, 2).subject()).isEqualTo("Your Revue recovery email was removed");
        assertThat(ana.remove(PASSWORD).getStatus()).isEqualTo(204);
        assertThat(StructuredEvents.named(output, "account.email_changed"))
            .extracting(event -> event.at("/state/to").asString())
            .containsExactly("verified", "none");
        assertThat(ana.confirm(resend.awaitEmail(waiting, 1).code()).getStatus()).isEqualTo(200);
    }

    @Test
    void addressInUseIsRefusedOnlyAfterTheRightCode() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String taken = verified(ana, "taken");
        clock.advance(MORE_THAN_A_MINUTE);
        var ben = EmailLearner.signedUp(mvc);

        assertThat(ben.propose(taken).getStatus()).isEqualTo(202);
        String code = resend.awaitEmail(taken, 2).code();
        assertProblem(ben.confirm(otherThan(code)), 400, "/problems/code-not-accepted");
        assertProblem(ben.confirm(code), 409, "/problems/email-in-use");

        assertThat(ben.state()).isEqualTo("none/" + taken);
        assertThat(ana.state()).isEqualTo(taken + "/none");
        ana.remove(PASSWORD);
        assertThat(ben.confirm(code).getStatus()).as("the code keeps its other tries").isEqualTo(200);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "ana", "ana@localhost", "aña@example.com", "ana@example.com, ben@example.com"})
    void unusableAddressIsRefusedBeforeThePasswordIsChecked(String unusable) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        jdbc.update("delete from authentication_attempts");

        assertThat(ana.propose("wrongpass", unusable).getStatus()).isEqualTo(400);

        assertThat(jdbc.queryForObject("select count(*) from authentication_attempts", Integer.class)).isZero();
        assertThat(ana.state()).isEqualTo("none/none");
    }

    @Test
    void savedAddressIsRefusedWithoutUsingUpAcode() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = verified(ana, "ana");
        clock.advance(MORE_THAN_A_MINUTE);

        var refused = ana.propose(address.toUpperCase());

        assertThat(refused.getStatus()).isEqualTo(400);
        assertThat(json(refused).get("detail").asString()).isEqualTo("That’s already your recovery email.");
        assertThat(codesMade(ana)).isEqualTo(1);
    }

    @Test
    void refusedSendsLeaveTheNewestCodeWorking() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = ana.address("ana");
        ana.propose(address);
        final String code = resend.awaitEmail(address, 1).code();

        assertProblem(ana.propose("wrongpass", ana.address("other")), 400, "/problems/wrong-password");
        assertProblem(ana.resend(), 429, "/problems/too-many-codes");
        assertProblem(ana.propose(address), 429, "/problems/too-many-codes");
        otherLearnersCodesToday(59, "VERIFY_EMAIL");
        assertProblem(ana.propose(ana.address("other")), 429, "/problems/email-limit-reached");

        assertThat(ana.state()).isEqualTo("none/" + address);
        assertThat(ana.confirm(code).getStatus()).isEqualTo(200);
    }

    @Test
    void sameAddressWaitsAminuteAndAcorrectedOneDoesNot() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = ana.address("ana");
        ana.propose(ana.address("mistyped"));
        assertThat(ana.propose(address).getStatus()).isEqualTo(202);
        clock.advance(Duration.ofMillis(14_500));

        var tooSoon = ana.resend();

        assertProblem(tooSoon, 429, "/problems/too-many-codes");
        assertThat(tooSoon.getHeader("Retry-After")).isEqualTo("46");
        clock.advance(Duration.ofMillis(45_499));
        assertThat(ana.resend().getHeader("Retry-After")).isEqualTo("1");
        clock.advance(Duration.ofMillis(1));
        assertThat(ana.resend().getStatus()).isEqualTo(202);
    }

    @Test
    void addingAndCancellingInAloopStopsAfterFiveCodesAday() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        for (int round = 1; round <= 5; round++) {
            assertThat(ana.propose(ana.address("round" + round)).getStatus()).isEqualTo(202);
            assertThat(ana.cancel().getStatus()).isEqualTo(204);
        }

        var sixth = ana.propose(ana.address("sixth"));

        assertProblem(sixth, 429, "/problems/too-many-codes");
        assertThat(sixth.getHeader("Retry-After")).isEqualTo(SECONDS_FROM_TEN_TO_MIDNIGHT);
        clock.advance(Duration.ofHours(14).minusMillis(1));
        assertThat(ana.propose(ana.address("sixth")).getHeader("Retry-After")).isEqualTo("1");
        clock.advance(Duration.ofMillis(1));
        assertThat(ana.propose(ana.address("sixth")).getStatus()).isEqualTo(202);
    }

    @Test
    void oneAddressGetsFiveCodesAdayFromAllAccounts() throws Exception {
        String shared = EmailLearner.signedUp(mvc).address("shared");
        for (int account = 1; account <= 5; account++) {
            assertThat(EmailLearner.signedUp(mvc).propose(shared).getStatus()).isEqualTo(202);
            clock.advance(MORE_THAN_A_MINUTE);
        }

        assertProblem(EmailLearner.signedUp(mvc).propose(shared), 429, "/problems/too-many-codes");
    }

    @Test
    void wholeAppMakes60VerificationCodesAnd80CodesAday() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        otherLearnersCodesToday(59, "VERIFY_EMAIL");
        assertThat(ana.propose(ana.address("sixtieth")).getStatus()).isEqualTo(202);

        var refused = ana.propose(ana.address("sixty-first"));

        assertProblem(refused, 429, "/problems/email-limit-reached");
        assertThat(refused.getHeader("Retry-After")).isEqualTo(SECONDS_FROM_TEN_TO_MIDNIGHT);
        jdbc.update("delete from auth_challenges");
        otherLearnersCodesToday(79, "RESET_PASSWORD");
        assertThat(ana.propose(ana.address("eightieth")).getStatus()).isEqualTo(202);
        assertProblem(ana.propose(ana.address("eighty-first")), 429, "/problems/email-limit-reached");
    }

    @Test
    void changedPasswordIsReportedToTheVerifiedAddressAtMostThreeTimesAday(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = verified(ana, "ana");
        String waiting = ana.address("waiting");
        ana.propose(waiting);
        resend.awaitEmail(waiting, 1);
        String current = PASSWORD;
        for (int change = 1; change <= 4; change++) {
            String next = "sampaguita garland " + change;
            assertThat(ana.changePassword(current, next).getStatus()).isEqualTo(204);
            current = next;
        }

        assertThat(resend.awaitEmail(address, 4).subject()).isEqualTo("Your Revue password was changed");
        assertThat(resend.sentTo(waiting)).as("an address nobody confirmed").hasSize(1);
        assertThat(emailEvents(output, "email.skipped", accountId(ana))).singleElement().satisfies(event -> {
            assertThat(event.at("/event/reason").asString()).isEqualTo("notice_limit");
            assertThat(event.at("/email/kind").asString()).isEqualTo("password_changed");
        });
    }

    @Test
    void repeatedChangesOfOthersDoNotSilenceAnotherLearnersNotice() throws Exception {
        for (int account = 1; account <= 3; account++) {
            var other = EmailLearner.signedUp(mvc);
            verified(other, "other");
            String current = PASSWORD;
            for (int change = 1; change <= 3; change++) {
                String next = "sampaguita garland " + change;
                assertThat(other.changePassword(current, next).getStatus()).isEqualTo(204);
                current = next;
            }
        }
        var ana = EmailLearner.signedUp(mvc);
        String address = verified(ana, "ana");

        ana.changePassword("sampaguita garland");

        assertThat(resend.awaitEmail(address, 2).subject()).isEqualTo("Your Revue password was changed");
    }

    @Test
    void waitingEmailIsNotSentOnceItsCodeOrAccountIsGone(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        var ben = EmailLearner.signedUp(mvc);
        final String deletedAddress = verified(ben, "deleted");
        final UUID deleted = accountId(ben);
        var released = new CountDownLatch(1);
        FakeResend.Reply held = exchange -> {
            waitFor(released);
            FakeResend.accepted("fake-held").send(exchange);
        };
        resend.replyNext(held, held);
        try {
            ana.propose(ana.address("slow"));
            resend.awaitEmail(ana.address("slow"), 1);
            ana.propose(ana.address("cancelled"));
            ana.cancel();
            ben.changePassword("sampaguita garland");
            jdbc.update("delete from users where id = ?", deleted);
        } finally {
            released.countDown();
        }

        await().until(
            () -> emailEvents(output, "email.skipped", accountId(ana)).size() == 1
                && emailEvents(output, "email.skipped", deleted).size() == 1);
        assertThat(resend.sentTo(ana.address("cancelled"))).isEmpty();
        assertThat(resend.sentTo(deletedAddress)).as("only its own code").hasSize(1);
    }

    @Test
    void sentEmailIsRecordedAndLogsHoldNoAddressCodeOrText(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = ana.address("private.address");
        ana.propose(address);
        var email = resend.awaitEmail(address, 1);
        ana.confirm(otherThan(email.code()));
        ana.confirm(email.code());
        ana.remove(PASSWORD);
        resend.awaitEmail(address, 2);

        UUID challenge = jdbc.queryForObject("select id from auth_challenges", UUID.class);
        assertThat(email.idempotencyKey()).isEqualTo(challenge.toString());
        await().until(() -> emailEvents(output, "email.sent", accountId(ana)).size() == 2);
        assertThat(jdbc.queryForObject("select sent_at is not null from auth_challenges", Boolean.class)).isTrue();
        var sent = emailEvents(output, "email.sent", accountId(ana)).getFirst();
        assertThat(sent.at("/email/kind").asString()).isEqualTo("verify_email");
        assertThat(sent.at("/challenge/id").asString()).isEqualTo(challenge.toString());
        assertThat(sent.at("/provider/message_id").asString()).startsWith("fake-");
        assertThat(sent.at("/operation/id").asString()).isEqualTo(
            StructuredEvents.named(output, "account.email_proposal").getFirst().at("/operation/id").asString());
        assertThat(StructuredEvents.named(output, "account.email_confirm"))
            .extracting(event -> event.at("/event/reason").asString())
            .containsExactly("code_not_accepted", "address_verified");
        assertThat(output.getAll())
            .doesNotContainIgnoringCase(address, "private.address", email.code(), "Type this code", FakeResend.API_KEY);
    }

    @Test
    void writesNeedAsessionFormTokenTheSameLearnerAndAsmallForm(CapturedOutput output) throws Exception {
        var guest = new AccountBrowser(mvc);
        guest.csrf();
        var ana = EmailLearner.signedUp(mvc);
        var formToken = ana.browser.cookies.remove("XSRF-TOKEN");
        for (String write : List.of("", "/resend", "/confirm", "/cancel", "/removal")) {
            String path = "/api/v1/me/email" + write;
            ana.browser.cookies.remove("XSRF-TOKEN");
            assertThat(guest.send(post(path)).getResponse().getStatus()).as(path).isEqualTo(401);
            assertThat(ana.send(post(path)).getStatus()).as(path).isEqualTo(403);
            ana.browser.cookies.put("XSRF-TOKEN", formToken);
            assertThat(ana.send(post(path).header("X-Revue-Learner", "someone")).getStatus()).as(path).isEqualTo(403);
            assertThat(ana.send(post(path).content("x".repeat(9000))).getStatus()).as(path).isEqualTo(413);
        }

        assertThat(guest.send(get("/api/v1/me/email")).getResponse().getStatus()).isEqualTo(401);
        for (String command : List.of("proposal", "resend", "confirm", "cancel", "removal")) {
            assertThat(StructuredEvents.named(output, "account.email_" + command)).as(command)
                .extracting(event -> event.at("/event/reason").asString())
                .containsExactly(
                    "authentication_required_or_rejected",
                    "access_denied",
                    "learner_mismatch",
                    "request_too_large");
        }
    }

    @Test
    void stateAndConfirmAskTheBrowserToRetryWhileTheDatabaseWakes(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = ana.address("ana");
        ana.propose(address);
        String code = resend.awaitEmail(address, 1).code();
        var unavailable = metrics.counter("revue.recovery-email.database.unavailable");
        double before = unavailable.count();
        var pool = dataSource.unwrap(HikariDataSource.class);
        var held = new ArrayList<Connection>();
        try {
            for (int i = 0; i < pool.getMaximumPoolSize(); i++) {
                held.add(pool.getConnection());
            }
            for (var answer : List.of(ana.send(get("/api/v1/me/email")), ana.confirm(code))) {
                assertThat(answer.getStatus()).isEqualTo(503);
                assertThat(answer.getHeader("Retry-After")).isEqualTo("1");
                assertThat(answer.getContentAsByteArray()).as("no problem type, so the page tries again").isEmpty();
            }
        } finally {
            for (var connection : held) {
                connection.close();
            }
        }

        assertThat(unavailable.count()).isEqualTo(before + 2);
        assertThat(ana.confirm(code).getStatus()).isEqualTo(200);
        assertThat(StructuredEvents.named(output, "account.email_confirm"))
            .extracting(
                event -> event.at("/log/level").asString() + " " + event.at("/event/outcome").asString() + " "
                    + event.at("/event/reason").asString())
            .containsExactly("INFO rejected database_unavailable", "INFO success address_verified");
    }

    private static void waitFor(CountDownLatch latch) {
        try {
            latch.await();
        } catch (InterruptedException _) {
            Thread.currentThread().interrupt();
        }
    }

    /** The sender logs in the background, so an earlier test's last email can be logged during this one. */
    private static List<JsonNode> emailEvents(CapturedOutput output, String name, UUID account) {
        return StructuredEvents.named(output, name)
            .stream()
            .filter(event -> event.at("/account/id").asString().equals(account.toString()))
            .toList();
    }

    private String verified(EmailLearner learner, String label) throws Exception {
        String address = learner.address(label);
        assertThat(learner.propose(address).getStatus()).isEqualTo(202);
        assertThat(learner.confirm(resend.awaitEmail(address, 1).code()).getStatus()).isEqualTo(200);
        return address;
    }

    private static String otherThan(String code) {
        return code.equals("00000000") ? "00000001" : "00000000";
    }

    private void otherLearnersCodesToday(int count, String purpose) throws Exception {
        UUID other = accountId(EmailLearner.signedUp(mvc));
        for (int code = 0; code < count; code++) {
            insertCode(other, purpose, clock.instant().minusSeconds(3600), true);
        }
    }

    private UUID unusedResetCode(EmailLearner learner) {
        return insertCode(accountId(learner), "RESET_PASSWORD", clock.instant(), false);
    }

    private UUID insertCode(UUID account, String purpose, Instant created, boolean used) {
        UUID id = UUID.randomUUID();
        var createdAt = created.atOffset(ZoneOffset.UTC);
        jdbc.update(
            """
                insert into auth_challenges
                    (id, user_id, purpose, email, token_hash, credential_version, created_at, expires_at, consumed_at)
                values (?, ?, ?, ?, encode(sha256(gen_random_uuid()::text::bytea), 'hex'), 0, ?, ?, ?)
                """,
            id,
            account,
            purpose,
            "VERIFY_EMAIL".equals(purpose) ? id + "@example.com" : null,
            createdAt,
            createdAt.plusDays(1),
            used ? createdAt : null);
        return id;
    }

    private boolean isUnused(UUID challenge) {
        return jdbc
            .queryForObject("select consumed_at is null from auth_challenges where id = ?", Boolean.class, challenge);
    }

    private List<String> storedCodes(EmailLearner learner) {
        return jdbc.queryForList(
            "select row_to_json(code)::text from auth_challenges code where user_id = ?",
            String.class,
            accountId(learner));
    }

    private int codesMade(EmailLearner learner) {
        return storedCodes(learner).size();
    }

    private UUID accountId(EmailLearner learner) {
        return jdbc.queryForObject("select id from users where username = ?", UUID.class, learner.name);
    }

    private static void assertProblem(MockHttpServletResponse response, int status, String type) {
        assertThat(response.getStatus()).isEqualTo(status);
        assertThat(json(response).get("type").asString()).isEqualTo(type);
    }
}
