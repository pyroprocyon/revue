package com.revue.identity.infrastructure.email;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.identity.FakeResend;
import com.revue.identity.FakeResend.Reply;
import com.revue.identity.application.VerificationCode;
import com.revue.identity.domain.EmailAddress;
import com.revue.identity.infrastructure.email.ResendClient.Accepted;
import com.revue.identity.infrastructure.email.ResendClient.MaybeSent;
import com.revue.identity.infrastructure.email.ResendClient.NoAnswer;
import com.revue.identity.infrastructure.email.ResendClient.Refused;
import java.io.IOException;
import java.net.URI;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

@Timeout(20)
class ResendClientTests {
    private static final Duration CALL_LIMIT = Duration.ofSeconds(1);

    private final OutgoingEmail email = OutgoingEmail.of(
        new VerificationCode(UUID.randomUUID(), UUID.randomUUID(), new EmailAddress("ana@example.com"), "00124578"));
    private final CountDownLatch testEnded = new CountDownLatch(1);
    private FakeResend resend;
    private ResendClient client;

    @BeforeEach
    void start() throws IOException {
        resend = new FakeResend();
        client = clientFor(resend.address());
    }

    @AfterEach
    void stop() {
        testEnded.countDown();
        client.close();
        resend.close();
    }

    @Test
    void sendsWhatResendAsksForAndReturnsItsMessageId() {
        resend.replyNext(FakeResend.accepted("message-1"));

        assertThat(client.send(email)).isEqualTo(new Accepted("message-1"));

        assertThat(resend.requests()).singleElement().satisfies(request -> {
            assertThat(request.method()).isEqualTo("POST");
            assertThat(request.authorization()).isEqualTo("Bearer " + FakeResend.API_KEY);
            assertThat(request.userAgent()).isEqualTo("Revue");
            assertThat(request.idempotencyKey()).isEqualTo(email.id().toString());
            assertThat(request.body().propertyNames())
                .containsExactlyInAnyOrder("from", "to", "reply_to", "subject", "html", "text");
            assertThat(request.body().path("from").asString()).isEqualTo("Revue <account@example.com>");
            assertThat(request.body().path("reply_to").asString()).isEqualTo("help@example.com");
            assertThat(request.to()).isEqualTo("ana@example.com");
            assertThat(request.code()).isEqualTo("00124578");
            assertThat(request.body().path("html").asString()).isEqualTo(email.text().html());
        });
    }

    @Test
    void acceptedEmailCountsAsSentEvenIfItsAnswerCannotBeRead() {
        resend.replyNext(FakeResend.status(200, "<html>"));

        assertThat(client.send(email)).isEqualTo(new Accepted("unknown"));
        assertThat(resend.requests()).hasSize(1);
    }

    @Test
    void serverErrorIsTriedOnceMoreWithTheSameKey() {
        resend.replyNext(FakeResend.status(500, "{}"), FakeResend.accepted("message-2"));

        assertThat(client.send(email)).isEqualTo(new Accepted("message-2"));
        assertTwoTriesWithTheSameKey();
    }

    @Test
    void secondServerErrorEndsTheTries() {
        resend.replyNext(FakeResend.status(500, "{}"), FakeResend.status(503, "{}"));

        assertThat(client.send(email)).isEqualTo(new Refused(503));
        assertTwoTriesWithTheSameKey();
    }

    @ParameterizedTest
    @ValueSource(ints = {400, 401, 403, 409, 422, 429})
    void refusalIsNotTriedAgain(int status) {
        resend.replyNext(FakeResend.status(status, "{}"));

        assertThat(client.send(email)).isEqualTo(new Refused(status));
        assertThat(resend.requests()).hasSize(1);
    }

    @Test
    void answerThatNeverStartsIsGivenUpAfterTwoLimitedTries() {
        Reply never = _ -> waitForTestEnd();
        resend.replyNext(never, never);

        assertGivesUpInTime();
    }

    @Test
    void answerThatStopsAfterItsHeadersIsGivenUpToo() {
        Reply stalled = exchange -> {
            exchange.sendResponseHeaders(200, 100);
            exchange.getResponseBody().write('{');
            exchange.getResponseBody().flush();
            waitForTestEnd();
        };
        resend.replyNext(stalled, stalled);

        assertGivesUpInTime();
    }

    @Test
    void slowFirstTryIsFollowedByAnotherWithTheSameKey() {
        resend.replyNext(_ -> waitForTestEnd(), FakeResend.accepted("message-3"));

        assertThat(client.send(email)).isEqualTo(new Accepted("message-3"));
        assertTwoTriesWithTheSameKey();
    }

    @ParameterizedTest
    @ValueSource(ints = {409, 429, 500})
    void refusalAfterNoAnswerMayStillHaveSentTheEmail(int status) {
        resend.replyNext(_ -> waitForTestEnd(), FakeResend.status(status, "{}"));

        assertThat(client.send(email)).isEqualTo(new MaybeSent("refused_after_no_answer", status));
        assertTwoTriesWithTheSameKey();
    }

    @Test
    void serviceThatIsDownIsReported() {
        resend.close();

        assertThat(client.send(email)).isEqualTo(new NoAnswer("connection_failed", true));
    }

    private void assertGivesUpInTime() {
        long started = System.nanoTime();

        assertThat(client.send(email)).isEqualTo(new NoAnswer("timeout", true));

        assertThat(Duration.ofNanos(System.nanoTime() - started))
            .isBetween(CALL_LIMIT.multipliedBy(2).minusMillis(50), CALL_LIMIT.multipliedBy(5));
        assertTwoTriesWithTheSameKey();
    }

    private void assertTwoTriesWithTheSameKey() {
        assertThat(resend.requests()).extracting(FakeResend.Request::idempotencyKey)
            .containsExactly(email.id().toString(), email.id().toString());
    }

    private void waitForTestEnd() {
        try {
            testEnded.await();
        } catch (InterruptedException _) {
            Thread.currentThread().interrupt();
        }
    }

    private static ResendClient clientFor(URI address) {
        return new ResendClient(
            new EmailSettings(FakeResend.API_KEY, address, "Revue <account@example.com>", "help@example.com"),
            CALL_LIMIT);
    }
}
