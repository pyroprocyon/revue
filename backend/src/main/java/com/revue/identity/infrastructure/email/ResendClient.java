package com.revue.identity.infrastructure.email;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpClient.Version;
import java.net.http.HttpRequest;
import java.net.http.HttpRequest.BodyPublishers;
import java.net.http.HttpResponse;
import java.net.http.HttpResponse.BodyHandlers;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

/** Sends one email through Resend's HTTPS API, because the host blocks SMTP on its free plan. */
final class ResendClient implements AutoCloseable {
    private static final Duration CONNECT_LIMIT = Duration.ofSeconds(2);
    private static final int SERVER_ERROR = 500;

    private final HttpClient http = HttpClient.newBuilder()
        .version(Version.HTTP_1_1)
        .connectTimeout(CONNECT_LIMIT)
        .build();
    private final JsonMapper json = JsonMapper.builder().build();
    private final EmailSettings settings;
    private final URI endpoint;
    private final Duration callLimit;

    ResendClient(EmailSettings settings, Duration callLimit) {
        this.settings = settings;
        this.callLimit = callLimit;
        endpoint = URI.create(settings.apiUrl() + "/emails");
    }

    /**
     * Tries once more when Resend doesn't answer or reports its own error. Both tries carry the same key, so Resend
     * never sends the email twice.
     */
    Answer send(OutgoingEmail email) {
        HttpRequest request = request(email);
        Answer first = sendOnce(request);
        if (!first.canRetry()) {
            return first;
        }
        Answer second = sendOnce(request);
        return first instanceof NoAnswer && second instanceof Refused(int status)
            ? new MaybeSent("refused_after_no_answer", status)
            : second;
    }

    private HttpRequest request(OutgoingEmail email) {
        var body = new Body(
            settings.from(),
            email.to().value(),
            settings.replyTo(),
            email.text().subject(),
            email.text().html(),
            email.text().plain());
        return HttpRequest.newBuilder(endpoint)
            .header("Authorization", "Bearer " + settings.apiKey())
            .header("Content-Type", "application/json")
            .header("User-Agent", "Revue")
            .header("Idempotency-Key", email.id().toString())
            .POST(BodyPublishers.ofString(json.writeValueAsString(body)))
            .build();
    }

    // In Java 25, the request's own timeout ends with the response headers, so a stalled body would never time out.
    private Answer sendOnce(HttpRequest request) {
        CompletableFuture<HttpResponse<String>> call = http.sendAsync(request, BodyHandlers.ofString());
        try {
            return answer(call.get(callLimit.toMillis(), TimeUnit.MILLISECONDS));
        } catch (TimeoutException _) {
            return new NoAnswer("timeout", true);
        } catch (ExecutionException failure) {
            boolean timedOut = failure.getCause() instanceof HttpTimeoutException;
            return new NoAnswer(timedOut ? "timeout" : "connection_failed", true);
        } catch (InterruptedException _) {
            Thread.currentThread().interrupt();
            return new NoAnswer("interrupted", false);
        } finally {
            call.cancel(true);
        }
    }

    private Answer answer(HttpResponse<String> response) {
        int status = response.statusCode();
        return status / 100 == 2 ? new Accepted(messageId(response.body())) : new Refused(status);
    }

    private String messageId(String body) {
        try {
            return json.readTree(body).path("id").asString("unknown");
        } catch (JacksonException _) {
            return "unknown";
        }
    }

    @Override
    public void close() {
        http.shutdownNow();
    }

    /** What happened to one email. */
    sealed interface Answer {
        default boolean canRetry() {
            return false;
        }
    }

    record Accepted(String messageId) implements Answer {
    }

    record Refused(int status) implements Answer {
        @Override
        public boolean canRetry() {
            return status >= SERVER_ERROR;
        }
    }

    /** Resend may still have sent the email. */
    record NoAnswer(String reason, boolean canRetry) implements Answer {
    }

    /** The first try got no answer, so it may have sent the email even though Resend refused the second. */
    record MaybeSent(String reason, int status) implements Answer {
    }

    private record Body(
        String from,
        String to,
        @JsonProperty("reply_to") String replyTo,
        String subject,
        String html,
        String text) {
    }
}
