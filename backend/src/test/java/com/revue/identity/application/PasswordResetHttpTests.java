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
import com.revue.identity.LockedOutBrowser;
import com.zaxxer.hikari.HikariDataSource;
import io.micrometer.core.instrument.MeterRegistry;
import java.sql.Connection;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.locks.LockSupport;
import javax.sql.DataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import tools.jackson.databind.JsonNode;

@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(properties = "revue.content.publish=false")
@AutoConfigureMockMvc
@Import({TestcontainersConfiguration.class, EmailTestConfiguration.class})
class PasswordResetHttpTests {
    private static final Duration MORE_THAN_A_MINUTE = Duration.ofSeconds(61);
    private static final Duration EVERY_REFUSED_CODE_TAKES = Duration.ofMillis(300);
    private static final String SECONDS_FROM_TEN_TO_MIDNIGHT = "50400";
    private static final String NEW_PASSWORD = "sampaguita garland";
    private static final String RESET_SUBJECT = "Set a new password for Revue";

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private DataSource dataSource;
    @Autowired
    private MeterRegistry metrics;
    @Autowired
    private AuthenticationAdmission admission;
    @Autowired
    private FakeResend resend;
    @Autowired
    private AdjustableClock clock;

    private LockedOutBrowser guest;

    @BeforeEach
    void startWithoutCodes() throws Exception {
        jdbc.update("delete from auth_challenges");
        clock.startNextDayAtTenUtc();
        guest = new LockedOutBrowser(mvc);
    }

    @Test
    void learnerSetsAnewPasswordWithTheEmailedCodeAndEveryOldSessionEnds(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        final var laptop = ana.onAnotherDevice();
        String address = verified(ana);

        assertThat(guest.askForCode(ana.name).getStatus()).isEqualTo(202);
        var email = resend.awaitEmail(address, 2);

        assertThat(email.subject()).isEqualTo(RESET_SUBJECT);
        assertThat(email.text()).contains("Your username is " + ana.name + ".", "It works for 30 minutes");
        var saved = guest.confirm(ana.name, email.code(), NEW_PASSWORD);
        assertThat(saved.getStatus()).isEqualTo(204);
        assertThat(saved.getHeader("Cache-Control")).contains("no-store", "private");
        assertThat(guest.send(get("/api/v1/me")).getStatus()).as("the code signs nobody in").isEqualTo(401);
        assertThat(ana.send(get("/api/v1/me")).getStatus()).isEqualTo(401);
        assertThat(laptop.send(get("/api/v1/me")).getStatus()).isEqualTo(401);
        assertThat(guest.signIn(ana.name, PASSWORD).getStatus()).isEqualTo(401);
        assertThat(guest.signIn(ana.name, NEW_PASSWORD).getStatus()).isEqualTo(200);
        assertThat(resend.awaitEmail(address, 3).subject()).isEqualTo("Your Revue password was changed");
        assertThat(StructuredEvents.named(output, "account.password_changed")).singleElement()
            .satisfies(event -> assertThat(event.at("/entity/id").asString()).isEqualTo(accountId(ana).toString()));
    }

    @Test
    void signedInBrowserThatResetsItsPasswordIsSignedOutToo() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = verified(ana);

        assertThat(ana.send(resetRequest("").param("name", ana.name)).getStatus()).isEqualTo(202);
        String code = resend.awaitEmail(address, 2).code();
        assertThat(ana.send(get("/api/v1/me")).getStatus()).as("asking ends nothing").isEqualTo(200);
        var confirmation = resetRequest("/confirm").param("name", ana.name)
            .param("code", code)
            .param("newPassword", NEW_PASSWORD);

        assertThat(ana.send(confirmation).getStatus()).isEqualTo(204);
        assertThat(ana.send(get("/api/v1/me")).getStatus()).isEqualTo(401);
        ana.browser.csrf();
        assertThat(ana.send(AccountBrowser.login(ana.name, NEW_PASSWORD)).getStatus()).isEqualTo(200);
    }

    @Test
    void emailAddressFindsTheAccountForAlearnerWhoForgotBoth() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = verified(ana);

        assertThat(guest.askForCode("  " + address.toUpperCase() + " ").getStatus()).isEqualTo(202);
        String code = resend.awaitEmail(address, 2).code();

        assertThat(guest.confirm(address, code, NEW_PASSWORD).getStatus()).isEqualTo(204);
        assertThat(guest.signIn(address, NEW_PASSWORD).getStatus()).isEqualTo(200);
    }

    @Test
    void accountWithAnameReservedLaterStillSignsInAndResetsItsPassword() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        final String address = verified(ana);
        String reserved = "revue_" + ana.name.substring(0, 12);
        jdbc.update("update users set username = ? where username = ?", reserved, ana.name);
        assertThat(guest.signIn(reserved, PASSWORD).getStatus()).isEqualTo(200);

        assertThat(guest.askForCode(reserved).getStatus()).isEqualTo(202);
        String code = resend.awaitEmail(address, 2).code();

        assertThat(guest.confirm(reserved, code, NEW_PASSWORD).getStatus()).isEqualTo(204);
        assertThat(guest.signIn(reserved, NEW_PASSWORD).getStatus()).isEqualTo(200);
    }

    @Test
    void codeWorksOnce() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String code = resetCode(ana, verified(ana));
        assertThat(guest.confirm(ana.name, code, NEW_PASSWORD).getStatus()).isEqualTo(204);

        assertCodeRefused(guest.confirm(ana.name, code, "jeepney by the sea"));

        assertThat(guest.signIn(ana.name, NEW_PASSWORD).getStatus()).isEqualTo(200);
    }

    @Test
    void afterFiveWrongTriesTheRightCodeFailsUntilAnewOneIsSent() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = verified(ana);
        String code = resetCode(ana, address);

        for (int wrongTry = 1; wrongTry <= 5; wrongTry++) {
            assertCodeRefused(guest.confirm(ana.name, otherThan(code), NEW_PASSWORD));
        }
        assertCodeRefused(guest.confirm(ana.name, code, NEW_PASSWORD));

        clock.advance(MORE_THAN_A_MINUTE);
        guest.askForCode(ana.name);
        String newer = resend.awaitEmail(address, 3).code();
        assertThat(guest.confirm(ana.name, newer, NEW_PASSWORD).getStatus()).isEqualTo(204);
    }

    @Test
    void newerCodeEndsTheOlderOneAndCodesEndAfter30Minutes() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = verified(ana);
        final String older = resetCode(ana, address);
        waitForEarlierRequests();
        clock.advance(MORE_THAN_A_MINUTE);
        guest.askForCode(ana.name);
        final String newer = resend.awaitEmail(address, 3).code();

        assertCodeRefused(guest.confirm(ana.name, older, NEW_PASSWORD));
        clock.advance(Duration.ofMinutes(30));
        assertCodeRefused(guest.confirm(ana.name, newer, NEW_PASSWORD));

        clock.startNextDayAtTenUtc();
        guest.askForCode(ana.name);
        String newest = resend.awaitEmail(address, 4).code();
        clock.advance(Duration.ofMinutes(30).minusSeconds(1));
        assertThat(guest.confirm(ana.name, newest, NEW_PASSWORD).getStatus()).isEqualTo(204);
    }

    @Test
    void currentPasswordAndUsernameAreRefusedOnlyAfterTheRightCodeAndCountAsTries() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String code = resetCode(ana, verified(ana));

        assertCodeRefused(guest.confirm(ana.name, otherThan(code), PASSWORD));
        assertCodeRefused(guest.confirm(ana.name, otherThan(code), ana.name));
        assertPasswordRefused(
            guest.confirm(ana.name, code, PASSWORD),
            "That’s your current password. Choose a different one.");
        assertPasswordRefused(
            guest.confirm(ana.name, code, ana.name.toUpperCase()),
            "That password is too common. Add a word or two.");

        assertThat(triesUsed(ana)).isEqualTo(4);
        assertThat(guest.confirm(ana.name, code, NEW_PASSWORD).getStatus()).as("the fifth try").isEqualTo(204);
    }

    @ParameterizedTest
    @CsvSource({"short, Use a password of 8–64 characters",
        "password123, That password is too common. Add a word or two.",
        "01/15/2004, Numbers alone are easy to guess. Add a word."})
    void weakPasswordIsRefusedForEveryNameBeforeAtryIsCounted(String weak, String reason) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String code = resetCode(ana, verified(ana));

        assertPasswordRefused(guest.confirm(ana.name, code, weak), reason);
        assertPasswordRefused(guest.confirm("nobody-has-this", code, weak), reason);

        assertThat(triesUsed(ana)).isZero();
    }

    @Test
    void busyServerCostsNoTry() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String code = resetCode(ana, verified(ana));

        try (var _ = admission.enterWithoutCounting()) {
            var busy = guest.confirm(ana.name, code, NEW_PASSWORD);
            assertThat(busy.getStatus()).isEqualTo(429);
            assertThat(busy.getHeader("Retry-After")).isEqualTo("1");
        }

        assertThat(triesUsed(ana)).isZero();
        assertThat(guest.confirm(ana.name, code, NEW_PASSWORD).getStatus()).isEqualTo(204);
    }

    @Test
    void passwordOrAddressChangeEndsAnUnusedCodeAndAnewOneCanStillBeMade() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = verified(ana);
        final String beforePasswordChange = resetCode(ana, address);
        ana.changePassword(NEW_PASSWORD);
        resend.awaitEmail(address, 3);
        assertCodeRefused(guest.confirm(ana.name, beforePasswordChange, "jeepney by the sea"));

        clock.advance(MORE_THAN_A_MINUTE);
        guest.askForCode(ana.name);
        final String beforeAddressChange = resend.awaitEmail(address, 4).code();
        String replacement = ana.address("replacement");
        ana.propose(NEW_PASSWORD, replacement);
        ana.confirm(resend.awaitEmail(replacement, 1).code());
        assertCodeRefused(guest.confirm(ana.name, beforeAddressChange, "jeepney by the sea"));

        clock.startNextDayAtTenUtc();
        guest.askForCode(ana.name);
        String newest = resend.awaitEmail(replacement, 2).code();
        assertCodeRefused(guest.confirm(address, newest, "jeepney by the sea"));
        assertThat(guest.confirm(ana.name, newest, "jeepney by the sea").getStatus()).isEqualTo(204);
    }

    @Test
    void accountWaitingForDeletionResetsUntilItsDeadlineWhichStays() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = verified(ana);
        ana.requestDeletion();
        final var deadline = deletionDeadline(ana);

        String code = resetCode(ana, address);
        assertThat(guest.confirm(ana.name, code, NEW_PASSWORD).getStatus()).isEqualTo(204);

        assertThat(deletionDeadline(ana)).isEqualTo(deadline);
        assertProblem(guest.signIn(ana.name, NEW_PASSWORD), 409, "/problems/account-deletion-pending");
        assertThat(guest.send(post("/api/v1/auth/deletion/cancel")).getStatus()).isEqualTo(200);
    }

    @Test
    void accountThatArestoreClosedGetsBackInThroughItsEmail() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = verified(ana);
        jdbc.update("update users set credential_reset_required = true where username = ?", ana.name);
        assertThat(guest.signIn(ana.name, PASSWORD).getStatus()).isEqualTo(401);

        String code = resetCode(ana, address);

        assertThat(guest.confirm(ana.name, code, NEW_PASSWORD).getStatus()).isEqualTo(204);
        assertThat(guest.signIn(ana.name, NEW_PASSWORD).getStatus()).isEqualTo(200);
    }

    @Test
    void rightCodeOfAnAccountThatClosedMeanwhileIsRefused() throws Exception {
        var suspended = EmailLearner.signedUp(mvc);
        final String suspendedCode = resetCode(suspended, verified(suspended));
        jdbc.update("update users set suspended_at = now() where username = ?", suspended.name);
        var pastDeadline = EmailLearner.signedUp(mvc);
        String address = verified(pastDeadline);
        pastDeadline.requestDeletion();
        String pastDeadlineCode = resetCode(pastDeadline, address);
        passDeadline(pastDeadline);

        assertCodeRefused(guest.confirm(suspended.name, suspendedCode, NEW_PASSWORD));
        assertCodeRefused(guest.confirm(pastDeadline.name, pastDeadlineCode, NEW_PASSWORD));
    }

    @Test
    void everyNameGetsTheSameAnswersAndOnlyAverifiedAccountGetsAnEmail() throws Exception {
        var verified = EmailLearner.signedUp(mvc);
        final String address = verified(verified);
        final var withoutEmail = EmailLearner.signedUp(mvc);
        var unconfirmed = EmailLearner.signedUp(mvc);
        unconfirmed.propose(unconfirmed.address("waiting"));
        var suspended = EmailLearner.signedUp(mvc);
        final String suspendedAddress = verified(suspended);
        jdbc.update("update users set suspended_at = now() where username = ?", suspended.name);
        var pastDeadline = EmailLearner.signedUp(mvc);
        final String pastDeadlineAddress = verified(pastDeadline);
        pastDeadline.requestDeletion();
        passDeadline(pastDeadline);
        var names = List.of(
            verified.name,
            address,
            withoutEmail.name,
            unconfirmed.name,
            unconfirmed.address("waiting"),
            suspended.name,
            suspendedAddress,
            pastDeadline.name,
            "nobody-has-this",
            "nobody@example.com",
            "not a name",
            "not@an@address",
            "");

        var asked = new ArrayList<String>();
        var refused = new ArrayList<String>();
        for (String name : names) {
            asked.add(everythingAstrangerSees(guest.askForCode(name)));
        }
        String code = resend.awaitEmail(address, 2).code();
        for (String name : names) {
            refused.add(everythingAstrangerSees(guest.confirm(name, otherThan(code), NEW_PASSWORD)));
        }

        assertThat(asked).hasSameSizeAs(names).containsOnly(asked.getFirst()).first().asString().startsWith("202 ");
        assertThat(refused).hasSameSizeAs(names).containsOnly(refused.getFirst()).first().asString().startsWith("400 ");
        assertThat(resetCodesMade()).isEqualTo(1);
        assertThat(resend.sentTo(suspendedAddress)).hasSize(1);
        assertThat(resend.sentTo(pastDeadlineAddress)).hasSize(1);
        assertThat(resend.sentTo(unconfirmed.address("waiting"))).hasSize(1);
    }

    @Test
    void refusedCodeTakesTheSameTimeWithAndWithoutAnAccount() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String code = resetCode(ana, verified(ana));

        for (String name : List.of(ana.name, "nobody-has-this")) {
            // Earlier work on a server thread can leave this behind, and it ends a single park at once.
            LockSupport.unpark(Thread.currentThread());
            long started = System.nanoTime();
            assertCodeRefused(guest.confirm(name, otherThan(code), NEW_PASSWORD));
            assertThat(Duration.ofNanos(System.nanoTime() - started)).as(name)
                .isGreaterThanOrEqualTo(EVERY_REFUSED_CODE_TAKES);
        }
    }

    @Test
    void accountGetsOneCodeAminuteAndTwoAdayWhileTheAnswerStaysTheSame() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        final String address = verified(ana);
        for (int code = 1; code <= 2; code++) {
            guest.askForCode(ana.name);
            resend.awaitEmail(address, code + 1);
            waitForEarlierRequests();
            clock.advance(Duration.ofSeconds(59));
            assertThat(guest.askForCode(address).getStatus()).isEqualTo(202);
            waitForEarlierRequests();
            assertThat(resetCodesMade()).isEqualTo(code);
            clock.advance(Duration.ofSeconds(1));
        }

        assertThat(guest.askForCode(ana.name).getStatus()).isEqualTo(202);
        waitForEarlierRequests();
        assertThat(resetCodesMade()).isEqualTo(2);
        clock.startNextDayAtTenUtc();
        guest.askForCode(ana.name);
        resend.awaitEmail(address, 4);
    }

    @Test
    void whenThe80CodesOfTheDayAreUsedEveryNameWaitsForTheNextDay() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        final String address = verified(ana);
        otherLearnersCodesToday(78);
        guest.askForCode(ana.name);
        final String code = resend.awaitEmail(address, 2).code();
        clock.advance(MORE_THAN_A_MINUTE);

        for (String name : List.of(ana.name, "nobody-has-this")) {
            var refused = guest.askForCode(name);
            assertProblem(refused, 429, "/problems/email-limit-reached");
            assertThat(Integer.parseInt(refused.getHeader("Retry-After")))
                .isEqualTo(Integer.parseInt(SECONDS_FROM_TEN_TO_MIDNIGHT) - MORE_THAN_A_MINUTE.toSeconds());
        }

        assertThat(guest.confirm(ana.name, code, NEW_PASSWORD).getStatus()).as("the newest code").isEqualTo(204);
    }

    @Test
    void oneNameAskedManyTimesWhileTheEmailServiceIsSlowTakesOnePlace() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        final String address = verified(ana);
        var ben = EmailLearner.signedUp(mvc);
        final String benAddress = verified(ben);
        var released = new CountDownLatch(1);
        resend.replyNext(heldUntil(released));
        try {
            var slow = EmailLearner.signedUp(mvc);
            slow.propose(slow.address("slow"));
            resend.awaitEmail(slow.address("slow"), 1);
            for (int request = 1; request <= 40; request++) {
                assertThat(guest.askForCode(ana.name).getStatus()).isEqualTo(202);
            }
            assertThat(guest.askForCode(ben.name).getStatus()).isEqualTo(202);
        } finally {
            released.countDown();
        }

        assertThat(resend.awaitEmail(address, 2).subject()).isEqualTo(RESET_SUBJECT);
        assertThat(resend.awaitEmail(benAddress, 2).subject()).isEqualTo(RESET_SUBJECT);
        assertThat(resetCodesMade()).isEqualTo(2);
    }

    @Test
    void whenEverySendingPlaceIsTakenEveryNameWaitsAminute() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        verified(ana);
        var slow = EmailLearner.signedUp(mvc);
        var waitingLearners = new ArrayList<EmailLearner>();
        for (int place = 1; place <= 20; place++) {
            waitingLearners.add(EmailLearner.signedUp(mvc));
        }
        var released = new CountDownLatch(1);
        holdEmailAndItsRetryUntil(released);
        try {
            slow.propose(slow.address("slow"));
            resend.awaitEmail(slow.address("slow"), 1);
            for (var waiting : waitingLearners) {
                waiting.propose(waiting.address("waiting"));
            }

            for (String name : List.of(ana.name, "nobody-has-this")) {
                var refused = guest.askForCode(name);
                assertThat(refused.getStatus()).isEqualTo(429);
                assertThat(refused.getHeader("Retry-After")).isEqualTo("60");
            }
        } finally {
            released.countDown();
        }
        assertThat(resetCodesMade()).isZero();
    }

    @Test
    void eachRouteAnswers300RequestsAminuteAndNeitherUsesTheSignInAttempts() throws Exception {
        final var ana = EmailLearner.signedUp(mvc);
        jdbc.update("delete from authentication_attempts");
        clock.advance(Duration.ofSeconds(15));
        for (int request = 1; request <= 300; request++) {
            assertThat(guest.askForCode("made-up-" + request).getStatus()).isEqualTo(202);
            assertThat(guest.confirm("made-up-" + request, "12345678", "short").getStatus()).isEqualTo(400);
        }

        for (var refused : List.of(
            guest.askForCode(ana.name),
            guest.askForCode("nobody-has-this"),
            guest.confirm(ana.name, "12345678", NEW_PASSWORD),
            guest.confirm("nobody-has-this", "12345678", NEW_PASSWORD))) {
            assertThat(refused.getStatus()).isEqualTo(429);
            assertThat(refused.getHeader("Retry-After")).isEqualTo("45");
        }

        assertThat(jdbc.queryForObject("select count(*) from authentication_attempts", Integer.class)).isZero();
        assertThat(guest.signIn(ana.name, PASSWORD).getStatus()).isEqualTo(200);
        clock.advance(Duration.ofSeconds(45));
        assertThat(guest.askForCode("nobody-has-this").getStatus()).isEqualTo(202);
    }

    @Test
    void bothStepsAskTheBrowserToRetryWhileTheDatabaseWakes(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = verified(ana);
        String code = resetCode(ana, address);
        clock.advance(MORE_THAN_A_MINUTE);
        var unavailable = metrics.counter("revue.password-reset.database.unavailable");
        double before = unavailable.count();
        var held = new ArrayList<Connection>();
        try {
            var pool = dataSource.unwrap(HikariDataSource.class);
            for (int i = 0; i < pool.getMaximumPoolSize(); i++) {
                held.add(pool.getConnection());
            }
            for (var answer : List.of(guest.askForCode(ana.name), guest.confirm(ana.name, code, NEW_PASSWORD))) {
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
        assertThat(resetCodesMade()).as("nothing was queued").isEqualTo(1);
        assertThat(guest.confirm(ana.name, code, NEW_PASSWORD).getStatus()).isEqualTo(204);
        assertThat(StructuredEvents.named(output, "account.password_reset_confirm"))
            .extracting(PasswordResetHttpTests::outcomeAndReason)
            .containsExactly("rejected database_unavailable", "success password_replaced");
    }

    @Test
    void logsTellWhatHappenedWithoutTheTypedNameTheCodeOrApassword(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = verified(ana);
        String code = resetCode(ana, address);
        guest.askForCode("typed-by-a-stranger");
        guest.confirm("typed-by-a-stranger", code, NEW_PASSWORD);
        guest.confirm(ana.name, code, PASSWORD);
        guest.confirm(ana.name, code, NEW_PASSWORD);
        resend.awaitEmail(address, 3);

        assertThat(StructuredEvents.named(output, "account.password_reset_request"))
            .extracting(PasswordResetHttpTests::outcomeAndReason)
            .containsExactly("success code_sent_if_account_can_get_one", "success code_sent_if_account_can_get_one");
        assertThat(StructuredEvents.named(output, "account.password_reset_confirm"))
            .allSatisfy(event -> assertThat(event.at("/entity/type").asString()).isEqualTo("account_password"))
            .extracting(PasswordResetHttpTests::outcomeAndReason)
            .containsExactly(
                "rejected code_not_accepted",
                "rejected password_not_accepted",
                "success password_replaced");
        UUID challenge = jdbc
            .queryForObject("select id from auth_challenges where purpose = 'RESET_PASSWORD'", UUID.class);
        await().untilAsserted(
            () -> assertThat(StructuredEvents.named(output, "email.sent"))
                .filteredOn(event -> event.at("/email/kind").asString().equals("reset_password"))
                .singleElement()
                .satisfies(sent -> {
                    assertThat(sent.at("/challenge/id").asString()).isEqualTo(challenge.toString());
                    assertThat(sent.at("/account/id").asString()).isEqualTo(accountId(ana).toString());
                    assertThat(sent.at("/operation/id").asString()).isEqualTo(
                        StructuredEvents.named(output, "account.password_reset_request")
                            .getFirst()
                            .at("/operation/id")
                            .asString());
                }));
        assertThat(
            jdbc.queryForObject(
                "select sent_at is not null from auth_challenges where id = ?",
                Boolean.class,
                challenge))
            .isTrue();
        assertThat(output.getAll())
            .doesNotContainIgnoringCase(address, "typed-by-a-stranger", code, NEW_PASSWORD, "Type this code");
    }

    @Test
    void bothRoutesNeedAformTokenAndAsmallForm() throws Exception {
        for (String path : List.of("/api/v1/auth/password-reset", "/api/v1/auth/password-reset/confirm")) {
            var withoutToken = new AccountBrowser(mvc);
            assertThat(withoutToken.send(post(path)).getResponse().getStatus()).as(path).isEqualTo(403);
            assertThat(guest.send(post(path).content("x".repeat(9000))).getStatus()).as(path).isEqualTo(413);
        }
    }

    private static FakeResend.Reply heldUntil(CountDownLatch released) {
        return exchange -> {
            try {
                released.await();
            } catch (InterruptedException _) {
                Thread.currentThread().interrupt();
            }
            FakeResend.accepted("fake-held").send(exchange);
        };
    }

    private String verified(EmailLearner learner) throws Exception {
        String address = learner.address("recovery");
        assertThat(learner.propose(address).getStatus()).isEqualTo(202);
        assertThat(learner.confirm(resend.awaitEmail(address, 1).code()).getStatus()).isEqualTo(200);
        return address;
    }

    /** Asks for the first reset code of an account whose address got only its verification code so far. */
    private String resetCode(EmailLearner learner, String address) throws Exception {
        assertThat(guest.askForCode(learner.name).getStatus()).isEqualTo(202);
        return resend.awaitEmail(address, 2).code();
    }

    private static MockHttpServletRequestBuilder resetRequest(String step) {
        return post("/api/v1/auth/password-reset" + step).contentType("application/x-www-form-urlencoded");
    }

    private void otherLearnersCodesToday(int count) throws Exception {
        jdbc.update("""
            insert into auth_challenges
                (id, user_id, purpose, token_hash, credential_version, created_at, expires_at, consumed_at)
            select gen_random_uuid(), id, 'RESET_PASSWORD', encode(sha256(gen_random_uuid()::text::bytea), 'hex'), 0,
                ?::timestamptz, ?::timestamptz + interval '1 day', ?::timestamptz
            from users, generate_series(1, ?) where username = ?
            """, today(), today(), today(), count, EmailLearner.signedUp(mvc).name);
    }

    private Object today() {
        Instant anHourAgo = clock.instant().minusSeconds(3600);
        return anHourAgo.atOffset(ZoneOffset.UTC);
    }

    /** One thread sends every email in order, so a new learner's code arrives after the earlier requests. */
    private void waitForEarlierRequests() throws Exception {
        verified(EmailLearner.signedUp(mvc));
    }

    private void holdEmailAndItsRetryUntil(CountDownLatch released) {
        resend.replyNext(heldUntil(released), heldUntil(released));
    }

    private int resetCodesMade() {
        return jdbc
            .queryForObject("select count(*) from auth_challenges where purpose = 'RESET_PASSWORD'", Integer.class);
    }

    private void passDeadline(EmailLearner learner) {
        jdbc.update("""
            update users set created_at = now() - interval '30 days', deletion_requested_at = now() - interval '9 days',
                purge_after = now() - interval '2 days'
            where username = ?
            """, learner.name);
    }

    private int triesUsed(EmailLearner learner) {
        return jdbc.queryForObject(
            "select failed_attempts from auth_challenges where user_id = ? and purpose = 'RESET_PASSWORD'",
            Integer.class,
            accountId(learner));
    }

    private Object deletionDeadline(EmailLearner learner) {
        return jdbc
            .queryForObject("select purge_after::text from users where username = ?", String.class, learner.name);
    }

    private UUID accountId(EmailLearner learner) {
        return jdbc.queryForObject("select id from users where username = ?", UUID.class, learner.name);
    }

    private static String otherThan(String code) {
        return code.equals("00000000") ? "00000001" : "00000000";
    }

    private static String everythingAstrangerSees(MockHttpServletResponse response) throws Exception {
        var headers = response.getHeaderNames()
            .stream()
            .sorted()
            .map(header -> header + "=" + response.getHeaders(header))
            .toList();
        return response.getStatus() + " " + headers + " " + response.getContentAsString();
    }

    private static String outcomeAndReason(JsonNode event) {
        return event.at("/event/outcome").asString() + " " + event.at("/event/reason").asString();
    }

    private static void assertCodeRefused(MockHttpServletResponse response) {
        assertProblem(response, 400, "/problems/code-not-accepted");
        assertThat(json(response).get("detail").asString()).isEqualTo(
            "That code isn’t right or no longer works. Use the one in the newest email, or send a new code.");
    }

    private static void assertPasswordRefused(MockHttpServletResponse response, String reason) {
        assertProblem(response, 400, "/problems/password-not-accepted");
        assertThat(json(response).get("detail").asString()).isEqualTo(reason);
    }

    private static void assertProblem(MockHttpServletResponse response, int status, String type) {
        assertThat(response.getStatus()).isEqualTo(status);
        assertThat(json(response).get("type").asString()).isEqualTo(type);
    }
}
