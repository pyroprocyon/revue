package com.revue.identity.infrastructure;

import com.revue.identity.infrastructure.ClientNetwork.Network;
import com.revue.identity.infrastructure.NetworkAttempts.Window;
import com.revue.identity.infrastructure.NetworkLimitSettings.Mode;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.net.URI;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.json.JsonMapper;

/**
 * Limits what one network can do with the public account forms. It runs before Spring Session, so a refused request
 * reads nothing from the database, and inside {@link AccountOperationLogFilter}, which logs the refusal.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 3)
@EnableConfigurationProperties(NetworkLimitSettings.class)
class NetworkLimitFilter extends OncePerRequestFilter {
    private static final Logger LOG = LoggerFactory.getLogger(NetworkLimitFilter.class);

    private final NetworkLimitSettings settings;
    private final ClientNetwork networks;
    private final NetworkAttempts attempts;
    private final Clock clock;
    private final MeterRegistry metrics;
    private final JsonMapper json;

    NetworkLimitFilter(
        NetworkLimitSettings settings,
        ClientNetwork networks,
        NetworkAttempts attempts,
        Clock clock,
        MeterRegistry metrics,
        JsonMapper json) {
        this.settings = settings;
        this.networks = networks;
        this.attempts = attempts;
        this.clock = clock;
        this.metrics = metrics;
        this.json = json;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return settings.mode() == Mode.OFF || NetworkLimit.on(request).isEmpty();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
        throws ServletException, IOException {
        Optional<Network> identified = networks.of(request);
        if (identified.isEmpty()) {
            chain.doFilter(request, response);
            return;
        }
        Network network = identified.get();
        request.setAttribute(AccountOperationLogFilter.NETWORK_ID, network.id());
        List<NetworkLimit> limits = NetworkLimit.on(request);
        Optional<Window> used = lastEndingUsedWindow(network, limits);
        used.ifPresent(this::countRefusal);
        if (used.isPresent() && settings.mode() == Mode.ENFORCE) {
            refuse(request, response, used.get());
            return;
        }
        int status = HttpServletResponse.SC_INTERNAL_SERVER_ERROR;
        try {
            chain.doFilter(request, response);
            status = response.getStatus();
        } finally {
            countAnswer(network, limits, status);
        }
    }

    private Optional<Window> lastEndingUsedWindow(Network network, List<NetworkLimit> limits) {
        return limits.stream()
            .map(limit -> attempts.currentWindow(network, limit))
            .filter(window -> attempts.counted(window) >= most(window.limit()))
            .max(Comparator.comparing(Window::end));
    }

    private int most(NetworkLimit limit) {
        return limit.most() * settings.scale();
    }

    private void countAnswer(Network network, List<NetworkLimit> limits, int status) {
        for (NetworkLimit limit : limits) {
            if (limit.counts(status)) {
                Window window = attempts.currentWindow(network, limit);
                if (attempts.count(window) == most(limit)) {
                    logLimitReached(window);
                }
            }
        }
    }

    private void countRefusal(Window window) {
        metrics.counter("revue.network.limit", "limit", window.limit().logName(), "mode", modeName()).increment();
    }

    private String modeName() {
        return settings.mode().name().toLowerCase(Locale.ROOT);
    }

    private void refuse(HttpServletRequest request, HttpServletResponse response, Window window) throws IOException {
        request.setAttribute(AccountOperationLogFilter.DENIAL_REASON, window.limit().logName());
        var problem = ProblemDetail.forStatusAndDetail(
            HttpStatus.TOO_MANY_REQUESTS,
            "Too many tries from your network. Wait, or try another connection.");
        problem
            .setType(URI.create(window.limit().lastsAday() ? "/problems/network-day-limit" : "/problems/network-busy"));
        response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
        response.setHeader(HttpHeaders.RETRY_AFTER, Long.toString(secondsUntil(window.end())));
        response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        json.writeValue(response.getOutputStream(), problem);
    }

    private long secondsUntil(Instant end) {
        return Math.max(1, Duration.between(clock.instant(), end).plusSeconds(1).minusNanos(1).toSeconds());
    }

    /**
     * The request that reaches a limit can be a successful one, whose operation ID also marks a line with the account's
     * ID. Without that ID here, a search by operation doesn't join the two, although their times are still close.
     */
    private void logLimitReached(Window window) {
        String operationId = MDC.get(AccountOperationLogFilter.OPERATION_ID);
        MDC.remove(AccountOperationLogFilter.OPERATION_ID);
        try {
            LOG.atWarn()
                .addKeyValue("event.name", "auth.network_limit_reached")
                .addKeyValue(AccountOperationLogFilter.NETWORK_ID_FIELD, window.network().id())
                .addKeyValue("limit.name", window.limit().logName())
                .addKeyValue("limit.most", most(window.limit()))
                .addKeyValue("limit.window_end", window.end().toString())
                .addKeyValue("limit.mode", modeName())
                .log("A network reached a limit");
        } finally {
            if (operationId != null) {
                MDC.put(AccountOperationLogFilter.OPERATION_ID, operationId);
            }
        }
    }
}
