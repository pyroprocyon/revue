package com.revue.identity.infrastructure.turnstile;

import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpClient.Version;
import java.net.http.HttpRequest;
import java.net.http.HttpRequest.BodyPublishers;
import java.net.http.HttpResponse;
import java.net.http.HttpResponse.BodyHandlers;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.stream.Collectors;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Asks Cloudflare's Siteverify whether a Turnstile token is good. */
final class TurnstileClient implements AutoCloseable {
    private static final Duration CONNECT_LIMIT = Duration.ofSeconds(1);
    private static final int OK = 200;
    private static final Set<String> SETTINGS_CODES = Set
        .of("missing-input-secret", "invalid-input-secret", "bad-request");
    private static final Set<String> REFUSED_CODES = Set.of("missing-input-response", "invalid-input-response");
    private static final String USED_OR_EXPIRED_CODE = "timeout-or-duplicate";
    private static final String CLOUDFLARE_FAILED_CODE = "internal-error";

    private final HttpClient http = HttpClient.newBuilder()
        .version(Version.HTTP_1_1)
        .connectTimeout(CONNECT_LIMIT)
        .build();
    private final JsonMapper json = JsonMapper.builder().build();
    private final TurnstileSettings settings;
    private final Duration tryLimit;

    TurnstileClient(TurnstileSettings settings, Duration tryLimit) {
        this.settings = settings;
        this.tryLimit = tryLimit;
    }

    /**
     * Tries once more when Cloudflare gives no usable answer. Both tries carry the same key, so Cloudflare doesn't
     * take the second for a reused token.
     */
    Answer verify(String token) {
        HttpRequest request = request(token);
        Answer first = verifyOnce(request);
        return first instanceof NoAnswer(_, boolean canRetry) && canRetry ? verifyOnce(request) : first;
    }

    private HttpRequest request(String token) {
        return HttpRequest.newBuilder(settings.verifyUrl())
            .header("Content-Type", "application/x-www-form-urlencoded")
            .header("User-Agent", "Revue")
            .POST(
                BodyPublishers.ofString(
                    form(
                        Map.of(
                            "secret",
                            settings.secretKey(),
                            "response",
                            token,
                            "idempotency_key",
                            UUID.randomUUID().toString()))))
            .build();
    }

    private static String form(Map<String, String> fields) {
        return fields.entrySet()
            .stream()
            .map(field -> field.getKey() + "=" + URLEncoder.encode(field.getValue(), StandardCharsets.UTF_8))
            .collect(Collectors.joining("&"));
    }

    // In Java 25, the request's own timeout ends with the response headers, so a stalled body would never time out.
    private Answer verifyOnce(HttpRequest request) {
        CompletableFuture<HttpResponse<String>> call = http.sendAsync(request, BodyHandlers.ofString());
        try {
            return read(call.get(tryLimit.toMillis(), TimeUnit.MILLISECONDS));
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

    private Answer read(HttpResponse<String> response) {
        return parsed(response.body()).filter(result -> result.path("success").isBoolean())
            .map(result -> answer(response.statusCode(), result))
            .orElseGet(() -> new NoAnswer("unreadable", true));
    }

    private Optional<JsonNode> parsed(String body) {
        try {
            return Optional.of(json.readTree(body));
        } catch (JacksonException _) {
            return Optional.empty();
        }
    }

    /** Reads the codes before the HTTP status, because Cloudflare answers a wrong secret with a 400. */
    private static Answer answer(int status, JsonNode result) {
        if (status == OK && result.path("success").asBoolean()) {
            return new Accepted();
        }
        List<String> codes = result.path("error-codes").valueStream().map(JsonNode::asString).toList();
        for (String code : codes) {
            if (SETTINGS_CODES.contains(code)) {
                return new WrongSettings(code);
            }
        }
        if (codes.contains(CLOUDFLARE_FAILED_CODE)) {
            return new NoAnswer(CLOUDFLARE_FAILED_CODE, true);
        }
        if (codes.contains(USED_OR_EXPIRED_CODE)) {
            return new UsedOrExpired();
        }
        return codes.stream()
            .filter(REFUSED_CODES::contains)
            .findFirst()
            .<Answer>map(Refused::new)
            .orElseGet(() -> new WrongSettings("unknown_code"));
    }

    @Override
    public void close() {
        http.shutdownNow();
    }

    sealed interface Answer {
    }

    record Accepted() implements Answer {
    }

    record Refused(String code) implements Answer {
    }

    /** The token was used before or is older than five minutes, so a fresh one can still pass. */
    record UsedOrExpired() implements Answer {
    }

    /** Cloudflare refused Revue's own request, so no visitor can pass until the settings are fixed. */
    record WrongSettings(String code) implements Answer {
    }

    record NoAnswer(String reason, boolean canRetry) implements Answer {
    }
}
