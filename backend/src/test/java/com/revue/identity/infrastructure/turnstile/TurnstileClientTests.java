package com.revue.identity.infrastructure.turnstile;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.identity.FakeTurnstile;
import com.revue.identity.FakeTurnstile.Reply;
import com.revue.identity.infrastructure.turnstile.TurnstileClient.Accepted;
import com.revue.identity.infrastructure.turnstile.TurnstileClient.NoAnswer;
import com.revue.identity.infrastructure.turnstile.TurnstileClient.Refused;
import com.revue.identity.infrastructure.turnstile.TurnstileClient.UsedOrExpired;
import com.revue.identity.infrastructure.turnstile.TurnstileClient.WrongSettings;
import com.revue.identity.infrastructure.turnstile.TurnstileSettings.Mode;
import java.io.IOException;
import java.time.Duration;
import java.util.concurrent.CountDownLatch;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

@Timeout(20)
class TurnstileClientTests {
    private static final Duration TRY_LIMIT = Duration.ofMillis(500);

    private final CountDownLatch testEnded = new CountDownLatch(1);
    private FakeTurnstile cloudflare;
    private TurnstileClient client;

    @BeforeEach
    void start() throws IOException {
        cloudflare = new FakeTurnstile();
        client = new TurnstileClient(
            new TurnstileSettings(
                Mode.ON,
                FakeTurnstile.SITE_KEY,
                FakeTurnstile.SECRET_KEY,
                cloudflare.address(),
                true),
            TRY_LIMIT);
    }

    @AfterEach
    void stop() {
        testEnded.countDown();
        client.close();
        cloudflare.close();
    }

    @Test
    void sendsTheTokenUnchangedAndNeverTheVisitorsAddress() {
        String token = "a+b&secret=c d%";

        assertThat(client.verify(token)).isEqualTo(new Accepted());

        assertThat(cloudflare.requests()).singleElement()
            .satisfies(
                form -> assertThat(form).containsOnlyKeys("secret", "response", "idempotency_key")
                    .containsEntry("secret", FakeTurnstile.SECRET_KEY)
                    .containsEntry("response", token));
    }

    @ParameterizedTest
    @ValueSource(strings = {"invalid-input-response", "missing-input-response"})
    void badTokenIsRefusedAfterOneTry(String code) {
        cloudflare.replyNext(FakeTurnstile.refused(200, code));

        assertThat(client.verify(FakeTurnstile.TOKEN)).isEqualTo(new Refused(code));
        assertThat(cloudflare.requests()).hasSize(1);
    }

    @Test
    void usedOrExpiredTokenIsToldApart() {
        cloudflare.replyNext(FakeTurnstile.refused(200, "timeout-or-duplicate"));

        assertThat(client.verify(FakeTurnstile.TOKEN)).isEqualTo(new UsedOrExpired());
    }

    @ParameterizedTest
    @CsvSource({"400, invalid-input-secret", "400, missing-input-secret", "400, bad-request"})
    void refusalOfRevuesOwnRequestIsNeverTheVisitorsFault(int status, String code) {
        cloudflare.replyNext(FakeTurnstile.refused(status, "invalid-input-response", code));

        assertThat(client.verify(FakeTurnstile.TOKEN)).isEqualTo(new WrongSettings(code));
    }

    @Test
    void unknownCodeIsNeverTheVisitorsFault() {
        cloudflare.replyNext(FakeTurnstile.refused(200, "something-new"), FakeTurnstile.refused(200));

        assertThat(client.verify(FakeTurnstile.TOKEN)).isEqualTo(new WrongSettings("unknown_code"));
        assertThat(client.verify(FakeTurnstile.TOKEN)).isEqualTo(new WrongSettings("unknown_code"));
    }

    @Test
    void cloudflaresOwnFailureIsTriedOnceMoreWithTheSameKey() {
        cloudflare.replyNext(FakeTurnstile.refused(200, "internal-error"), FakeTurnstile.accepted());

        assertThat(client.verify(FakeTurnstile.TOKEN)).isEqualTo(new Accepted());
        assertTwoTriesWithTheSameKey();
    }

    @ParameterizedTest
    @CsvSource({"500, <html>", "502, ''", "200, null", "200, []", "503, {\"success\":true}"})
    void unusableAnswerNeverPasses(int status, String body) {
        cloudflare.replyNext(FakeTurnstile.status(status, body), FakeTurnstile.status(status, body));

        assertThat(client.verify(FakeTurnstile.TOKEN)).isNotInstanceOf(Accepted.class);
    }

    @Test
    void answerThatNeverStartsIsGivenUpAfterTwoLimitedTries() {
        Reply never = _ -> waitForTestEnd();
        cloudflare.replyNext(never, never);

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
        cloudflare.replyNext(stalled, stalled);

        assertGivesUpInTime();
    }

    @Test
    void serviceThatIsDownIsReported() {
        cloudflare.close();

        assertThat(client.verify(FakeTurnstile.TOKEN)).isEqualTo(new NoAnswer("connection_failed", true));
    }

    private void assertGivesUpInTime() {
        long started = System.nanoTime();

        assertThat(client.verify(FakeTurnstile.TOKEN)).isEqualTo(new NoAnswer("timeout", true));

        assertThat(Duration.ofNanos(System.nanoTime() - started))
            .isBetween(TRY_LIMIT.multipliedBy(2).minusMillis(50), TRY_LIMIT.multipliedBy(6));
        assertTwoTriesWithTheSameKey();
    }

    private void assertTwoTriesWithTheSameKey() {
        assertThat(cloudflare.requests()).hasSize(2)
            .extracting(form -> form.get("idempotency_key"))
            .doesNotContainNull()
            .containsOnly(cloudflare.requests().getFirst().get("idempotency_key"));
    }

    private void waitForTestEnd() {
        try {
            testEnded.await();
        } catch (InterruptedException _) {
            Thread.currentThread().interrupt();
        }
    }
}
