package com.revue.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Stands in for Resend over real HTTP, so tests never send email. It accepts every email unless told otherwise. */
public final class FakeResend implements AutoCloseable {
    public static final String API_KEY = "synthetic-email-key";

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final Pattern CODE = Pattern.compile("(?m)^\\d{8}$");

    private final List<Request> requests = new CopyOnWriteArrayList<>();
    private final ConcurrentLinkedQueue<Reply> nextReplies = new ConcurrentLinkedQueue<>();
    private final ExecutorService connections = Executors.newVirtualThreadPerTaskExecutor();
    private final HttpServer server;

    public FakeResend() throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.setExecutor(connections);
        server.createContext("/emails", this::receive);
        server.start();
    }

    private void receive(HttpExchange exchange) throws IOException {
        var headers = exchange.getRequestHeaders();
        requests.add(
            new Request(
                exchange.getRequestMethod(),
                headers.getFirst("Authorization"),
                headers.getFirst("User-Agent"),
                headers.getFirst("Idempotency-Key"),
                JSON.readTree(exchange.getRequestBody().readAllBytes())));
        Reply reply = nextReplies.poll();
        (reply == null ? accepted("fake-" + UUID.randomUUID()) : reply).send(exchange);
    }

    public URI address() {
        return URI.create("http://127.0.0.1:" + server.getAddress().getPort());
    }

    /** Uses these replies, in order, before accepting emails again. */
    public void replyNext(Reply... replies) {
        nextReplies.addAll(List.of(replies));
    }

    public static Reply accepted(String messageId) {
        return status(200, "{\"id\":\"" + messageId + "\"}");
    }

    public static Reply status(int status, String body) {
        return exchange -> {
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        };
    }

    public List<Request> requests() {
        return List.copyOf(requests);
    }

    public List<Request> sentTo(String address) {
        return requests.stream().filter(request -> request.to().equals(address)).toList();
    }

    /** Waits until this address has received that many emails, and returns the newest one. */
    public Request awaitEmail(String address, int count) {
        await().atMost(Duration.ofSeconds(10)).until(() -> sentTo(address).size() >= count);
        assertThat(sentTo(address)).hasSize(count);
        return sentTo(address).getLast();
    }

    @Override
    public void close() {
        server.stop(0);
        connections.shutdownNow();
    }

    /** Answers one request, or leaves it waiting. */
    @FunctionalInterface
    public interface Reply {
        void send(HttpExchange exchange) throws IOException;
    }

    /** One request to send an email, as Resend would receive it. */
    public record Request(String method, String authorization, String userAgent, String idempotencyKey, JsonNode body) {

        public String to() {
            return body.path("to").asString();
        }

        public String subject() {
            return body.path("subject").asString();
        }

        public String text() {
            return body.path("text").asString();
        }

        public String html() {
            return body.path("html").asString();
        }

        /** The eight digits on their own line of the plain text. */
        public String code() {
            var code = CODE.matcher(text());
            assertThat(code.find()).as("a code in the email").isTrue();
            return code.group();
        }
    }
}
