package com.revue.identity;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.stream.Collectors;

/**
 * Stands in for Cloudflare's Siteverify over real HTTP. The keys and the token are the ones Cloudflare documents for
 * tests, and the answers were copied from Siteverify on December 24, 2026.
 */
public final class FakeTurnstile implements AutoCloseable {
    public static final String SITE_KEY = "1x00000000000000000000AA";
    public static final String SECRET_KEY = "1x0000000000000000000000000000000AA";
    public static final String TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

    private final List<Map<String, String>> requests = new CopyOnWriteArrayList<>();
    private final ConcurrentLinkedQueue<Reply> nextReplies = new ConcurrentLinkedQueue<>();
    private final ExecutorService connections = Executors.newVirtualThreadPerTaskExecutor();
    private final HttpServer server;

    public FakeTurnstile() throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.setExecutor(connections);
        server.createContext("/siteverify", this::receive);
        server.start();
    }

    private void receive(HttpExchange exchange) throws IOException {
        requests.add(form(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)));
        Reply reply = nextReplies.poll();
        (reply == null ? accepted() : reply).send(exchange);
    }

    private static Map<String, String> form(String body) {
        return Arrays.stream(body.split("&"))
            .map(field -> field.split("=", 2))
            .collect(Collectors.toMap(field -> field[0], field -> decoded(field[1])));
    }

    private static String decoded(String value) {
        return URLDecoder.decode(value, StandardCharsets.UTF_8);
    }

    public URI address() {
        return URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/siteverify");
    }

    /** Uses these replies, in order, before accepting tokens again. */
    public void replyNext(Reply... replies) {
        nextReplies.addAll(List.of(replies));
    }

    public static Reply accepted() {
        return status(200, """
            {"challenge_ts":"2026-12-23T23:54:24.522Z","error-codes":[],"hostname":"example.com",
            "metadata":{"result_with_testing_key":true},"success":true}""");
    }

    public static Reply refused(int status, String... codes) {
        String quoted = Arrays.stream(codes).map(code -> "\"" + code + "\"").collect(Collectors.joining(","));
        return status(status, "{\"error-codes\":[" + quoted + "],\"success\":false,\"messages\":[]}");
    }

    public static Reply status(int status, String body) {
        return exchange -> {
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        };
    }

    /** The form fields of each request, as Cloudflare would receive them. */
    public List<Map<String, String>> requests() {
        return List.copyOf(requests);
    }

    public void forgetRequests() {
        requests.clear();
        nextReplies.clear();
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
}
