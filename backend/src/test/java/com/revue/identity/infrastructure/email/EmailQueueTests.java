package com.revue.identity.infrastructure.email;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.revue.identity.FakeResend;
import com.revue.identity.FakeResend.Reply;
import com.revue.identity.application.AccountEmails.Notice;
import com.revue.identity.application.ResetCode;
import com.revue.identity.application.VerificationCode;
import com.revue.identity.domain.EmailAddress;
import com.revue.identity.domain.Username;
import com.revue.identity.infrastructure.persistence.JdbcEmailDeliveryStore;
import com.sun.net.httpserver.HttpExchange;
import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.IntStream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.dao.DataAccessResourceFailureException;

@Timeout(30)
class EmailQueueTests {
    private static final Instant NOW = Instant.parse("2026-12-22T10:00:00Z");
    private static final Duration LONGER_THAN_CLOSING_WAITS = Duration.ofSeconds(20);

    private final JdbcEmailDeliveryStore deliveries = mock(JdbcEmailDeliveryStore.class);
    private final CountDownLatch released = new CountDownLatch(1);
    private final Reply acceptedOnceReleased = exchange -> {
        waitForRelease();
        FakeResend.accepted("held").send(exchange);
    };
    private final Logger logger = (Logger) LoggerFactory.getLogger(EmailQueue.class);
    private final ListAppender<ILoggingEvent> log = new ListAppender<>() {
        @Override
        protected void append(ILoggingEvent event) {
            event.prepareForDeferredProcessing();
            super.append(event);
        }
    };
    private FakeResend resend;
    private EmailQueue emails;

    @BeforeEach
    void start() throws IOException {
        log.list = new CopyOnWriteArrayList<>();
        log.start();
        logger.addAppender(log);
        resend = new FakeResend();
        when(deliveries.codeIsCurrent(any())).thenReturn(true);
        when(deliveries.accountExists(any())).thenReturn(true);
        var clock = Clock.fixed(NOW, ZoneOffset.UTC);
        var settings = new EmailSettings(
            FakeResend.API_KEY,
            resend.address(),
            "Revue <account@example.com>",
            "help@example.com");
        emails = new EmailQueue(
            new ResendClient(settings, LONGER_THAN_CLOSING_WAITS),
            deliveries,
            new NoticeAllowance(clock),
            new EmailAddress("help@example.com"),
            "https://revue.example",
            clock);
    }

    @AfterEach
    void stop() {
        released.countDown();
        emails.close();
        resend.close();
        logger.detachAppender(log);
    }

    @Test
    void whileOneEmailIsSlowTwentyWaitAndTheNextIsDropped() {
        resend.replyNext(acceptedOnceReleased);
        emails.sendVerificationCode(code("first@example.com"));
        await().until(() -> resend.requests().size() == 1);
        List<String> waiting = IntStream.rangeClosed(1, 20)
            .mapToObj(number -> "waiting" + number + "@example.com")
            .toList();
        waiting.forEach(address -> emails.sendVerificationCode(code(address)));
        var dropped = code("dropped@example.com");

        emails.sendVerificationCode(dropped);

        assertThat(logged("email.failed")).singleElement()
            .satisfies(
                event -> assertThat(event).containsEntry("event.reason", "queue_full")
                    .containsEntry("challenge.id", dropped.challengeId().toString()));
        assertThat(resend.requests()).as("the caller never waited for the first email").hasSize(1);
        released.countDown();
        await().until(() -> resend.requests().size() == 21);
        assertThat(resend.requests().stream().skip(1)).extracting(FakeResend.Request::to)
            .containsExactlyElementsOf(waiting);
    }

    @Test
    void codeThatEndedAndNoticeForAdeletedAccountAreNotSent() {
        var ended = code("ended@example.com");
        UUID deleted = UUID.randomUUID();
        when(deliveries.codeIsCurrent(ended.challengeId())).thenReturn(false);
        when(deliveries.accountExists(deleted)).thenReturn(false);

        emails.sendVerificationCode(ended);
        emails.tell(deleted, new EmailAddress("deleted@example.com"), Notice.PASSWORD_CHANGED);
        emails.sendVerificationCode(code("current@example.com"));

        await().until(() -> !resend.requests().isEmpty());
        assertThat(resend.requests()).extracting(FakeResend.Request::to).containsExactly("current@example.com");
        assertThat(logged("email.skipped"))
            .extracting(event -> event.get("email.kind") + " " + event.get("event.reason"))
            .containsExactly("verify_email no_longer_current", "password_changed no_longer_current");
    }

    @Test
    void refusalIsLoggedWithItsStatusAndLeavesTheCodeWithoutAsentTime() {
        resend.replyNext(FakeResend.status(429, "{\"message\":\"private@example.com reached the quota\"}"));
        var refused = code("private@example.com");

        emails.sendVerificationCode(refused);

        var failed = awaitEvent("email.failed");
        assertThat(failed).containsEntry("event.reason", "refused")
            .containsEntry("http.response.status_code", 429)
            .containsEntry("email.kind", "verify_email")
            .containsEntry("challenge.id", refused.challengeId().toString());
        verify(deliveries, never()).recordCodeSent(any(), any());
        assertThat(failed.values().toString()).doesNotContain("private@example.com", refused.digits(), "quota");
    }

    @Test
    void refusalAfterAnUnansweredTryIsLoggedAsUnknown() {
        resend.replyNext(HttpExchange::close, FakeResend.status(409, "{}"));

        emails.sendVerificationCode(code("ana@example.com"));

        assertThat(awaitEvent("email.failed")).containsEntry("event.outcome", "unknown")
            .containsEntry("event.reason", "refused_after_no_answer")
            .containsEntry("http.response.status_code", 409);
    }

    @Test
    void databaseFailureBeforeSendingIsLoggedAndTheNextEmailStillGoes() {
        var unchecked = code("unchecked@example.com");
        when(deliveries.codeIsCurrent(unchecked.challengeId()))
            .thenThrow(new DataAccessResourceFailureException("asleep"));

        try (var _ = MDC.putCloseable("operation.id", "the-request")) {
            emails.sendVerificationCode(unchecked);
        }
        emails.sendVerificationCode(code("next@example.com"));

        assertThat(awaitEvent("email.failed")).containsEntry("event.reason", "DataAccessResourceFailureException")
            .containsEntry("operation.id", "the-request");
        await().until(() -> resend.requests().size() == 1);
        assertThat(resend.sentTo("next@example.com")).hasSize(1);
    }

    @Test
    void sentEmailIsNotReportedAsFailedWhenItsTimeCannotBeSaved() {
        var sent = code("ana@example.com");
        doThrow(new DataAccessResourceFailureException("asleep")).when(deliveries)
            .recordCodeSent(sent.challengeId(), NOW);

        emails.sendVerificationCode(sent);

        assertThat(awaitEvent("email.sent_time_save")).containsEntry("event.outcome", "failure");
        assertThat(logged("email.sent")).hasSize(1);
        assertThat(logged("email.failed")).isEmpty();
    }

    @Test
    void closingSendsTheWaitingEmailsAndRefusesNewOnes() {
        for (int number = 1; number <= 5; number++) {
            emails.sendVerificationCode(code("waiting" + number + "@example.com"));
        }

        emails.close();
        emails.sendVerificationCode(code("late@example.com"));

        assertThat(resend.requests()).hasSize(5);
        assertThat(logged("email.failed")).singleElement()
            .satisfies(event -> assertThat(event).containsEntry("event.reason", "shutting_down"));
    }

    @Test
    void closingStopsWaitingForAserviceThatNeverAnswersAndLogsEveryUnsentEmail() {
        resend.replyNext(acceptedOnceReleased);
        emails.sendVerificationCode(code("stuck@example.com"));
        await().until(() -> resend.requests().size() == 1);
        emails.sendVerificationCode(code("waiting@example.com"));

        emails.close();

        await().until(() -> logged("email.failed").size() == 2);
        assertThat(logged("email.failed")).extracting(event -> event.get("event.reason"))
            .containsExactlyInAnyOrder("interrupted", "shutting_down");
        assertThat(resend.requests()).hasSize(1);
    }

    @Test
    void resetCodeIsMadeByTheSendingThreadAndItsAccountWaitsOnce() {
        resend.replyNext(acceptedOnceReleased);
        emails.sendVerificationCode(code("first@example.com"));
        await().until(() -> resend.requests().size() == 1);
        UUID account = UUID.randomUUID();
        var made = new AtomicInteger();

        for (int request = 1; request <= 30; request++) {
            emails.sendResetCode(account, () -> {
                made.incrementAndGet();
                return Optional.of(resetCode(account));
            });
        }

        assertThat(made).as("codes made while the request waits").hasValue(0);
        assertThat(emails.hasRoom()).isTrue();
        released.countDown();
        await().until(() -> logged("email.sent").size() == 2);
        assertThat(made).hasValue(1);
        // The account can wait again just after its email is logged, so another email shows that the sender went on.
        emails.sendVerificationCode(code("next@example.com"));
        await().until(() -> logged("email.sent").size() == 3);
        emails.sendResetCode(account, () -> Optional.of(resetCode(account)));
        await().until(() -> logged("email.sent").size() == 4);
    }

    @Test
    void whenTheLastPlaceIsTakenTheResetIsLoggedWithItsAccountAndCanBeAskedForAgain() {
        resend.replyNext(acceptedOnceReleased);
        emails.sendVerificationCode(code("first@example.com"));
        await().until(() -> resend.requests().size() == 1);
        for (int place = 1; place <= 20; place++) {
            emails.sendVerificationCode(code("waiting" + place + "@example.com"));
        }
        assertThat(emails.hasRoom()).isFalse();
        UUID account = UUID.randomUUID();

        emails.sendResetCode(account, () -> Optional.of(resetCode(account)));

        assertThat(logged("email.reset_code_not_made")).singleElement()
            .satisfies(
                event -> assertThat(event).containsEntry("event.reason", "queue_full")
                    .containsEntry("event.outcome", "failure")
                    .containsEntry("account.id", account.toString()));
        released.countDown();
        await().until(() -> logged("email.sent").size() == 21);
        emails.sendResetCode(account, () -> Optional.of(resetCode(account)));
        await().until(() -> logged("email.sent").size() == 22);
    }

    @Test
    void resetThatMakesNoCodeOrFailsIsLoggedAndTheNextEmailStillGoes() {
        UUID refused = UUID.randomUUID();
        UUID failed = UUID.randomUUID();

        emails.sendResetCode(refused, Optional::empty);
        emails.sendResetCode(failed, () -> {
            throw new DataAccessResourceFailureException("private@example.com asleep");
        });
        emails.sendVerificationCode(code("next@example.com"));

        await().until(() -> logged("email.sent").size() == 1);
        assertThat(logged("email.reset_code_not_made"))
            .extracting(
                event -> event.get("account.id") + " " + event.get("event.outcome") + " " + event.get("event.reason"))
            .containsExactly(
                refused + " skipped account_or_limit_changed",
                failed + " failure DataAccessResourceFailureException");
        assertThat(logged("email.reset_code_not_made").toString()).doesNotContain("private@example.com");
    }

    private static ResetCode resetCode(UUID account) {
        return new ResetCode(
            UUID.randomUUID(),
            account,
            new EmailAddress("locked.out@example.com"),
            new Username("ana_reyes"),
            "00124578");
    }

    private Map<String, Object> awaitEvent(String name) {
        await().until(() -> !logged(name).isEmpty());
        return logged(name).getFirst();
    }

    /** The fields and message of every event with this name. */
    private List<Map<String, Object>> logged(String name) {
        return log.list.stream()
            .map(EmailQueueTests::fields)
            .filter(event -> name.equals(event.get("event.name")))
            .toList();
    }

    private static Map<String, Object> fields(ILoggingEvent event) {
        var fields = new HashMap<String, Object>(event.getMDCPropertyMap());
        fields.put("message", event.getFormattedMessage());
        event.getKeyValuePairs().forEach(field -> fields.put(field.key, field.value));
        return fields;
    }

    private static VerificationCode code(String address) {
        return new VerificationCode(UUID.randomUUID(), UUID.randomUUID(), new EmailAddress(address), "00124578");
    }

    private void waitForRelease() {
        try {
            released.await();
        } catch (InterruptedException _) {
            Thread.currentThread().interrupt();
        }
    }
}
