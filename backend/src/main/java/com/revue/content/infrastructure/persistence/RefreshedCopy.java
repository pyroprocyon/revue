package com.revue.content.infrastructure.persistence;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import java.util.function.ToIntFunction;
import java.util.function.UnaryOperator;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.NestedExceptionUtils;

/**
 * Keeps one value from the database in memory, so visitors read the database at most once per lifetime.
 *
 * <p>The first visit after the copy is older than its lifetime starts a refresh, with no scheduled job, so nothing
 * reads the database without a visitor. That visit and any during the refresh get the old copy, so none of them waits
 * for a paused database to wake. Without a copy, or with a zero lifetime, the visit itself reads the database.
 */
final class RefreshedCopy<T> {

    /** The words that tell one copy's log events from another's. */
    record LogNames(String event, String subject, String sizeField, String oldCopyField) {
    }

    private static final Logger LOG = LoggerFactory.getLogger(RefreshedCopy.class);

    private static final Duration RETRY_AFTER_FAILURE = Duration.ofMinutes(1);

    // The JDBC driver sets no read timeout, so a connection that stalls mid-read could otherwise block every later
    // refresh until a restart.
    private static final Duration STALLED_REFRESH = Duration.ofMinutes(5);

    private static final String EVENT_NAME = "event.name";

    private static final String EVENT_OUTCOME = "event.outcome";

    private static final String EVENT_DURATION_NANOS = "event.duration";

    private static final String EVENT_REASON = "event.reason";

    private final Supplier<T> read;

    private final ToIntFunction<T> size;

    private final LogNames names;

    private final Clock clock;

    private final Duration lifetime;

    private final Executor background;

    private final Object refreshing = new Object();

    private final AtomicReference<@Nullable BackgroundRefresh<T>> backgroundRefresh = new AtomicReference<>();

    private final AtomicReference<@Nullable Copy<T>> copy = new AtomicReference<>();

    RefreshedCopy(
        Supplier<T> read,
        ToIntFunction<T> size,
        LogNames names,
        Clock clock,
        Duration lifetime,
        Executor background) {
        if (lifetime.isNegative()) {
            throw new IllegalArgumentException("revue.public-reviewers.copy-lifetime must not be negative");
        }
        this.read = read;
        this.size = size;
        this.names = names;
        this.clock = clock;
        this.lifetime = lifetime;
        this.background = background;
    }

    T current() {
        Copy<T> current = copy.get();
        if (current != null && current.servesAt(clock.instant())) {
            return current.value();
        }
        if (current != null && !lifetime.isZero()) {
            refreshInBackground(clock.instant());
            return current.value();
        }
        synchronized (refreshing) {
            current = copy.get();
            Instant now = clock.instant();
            if (current == null || !current.servesAt(now)) {
                current = refreshed(current, now);
                copy.set(current);
            }
            return current.value();
        }
    }

    /**
     * Applies a saved change to the copy. A refresh that is running may have read the database before the change, so
     * the change is applied again to what it read.
     */
    void change(UnaryOperator<T> change) {
        synchronized (refreshing) {
            BackgroundRefresh<T> running = backgroundRefresh.get();
            if (running != null) {
                running.missedChanges().add(change);
            }
            Copy<T> current = copy.get();
            if (current != null) {
                copy.set(current.changed(change));
            }
        }
    }

    /** Drops the copy and any refresh that is running, so the next visit reads the database. */
    void forget() {
        synchronized (refreshing) {
            backgroundRefresh.set(null);
            copy.set(null);
        }
    }

    private void refreshInBackground(Instant now) {
        BackgroundRefresh<T> running = backgroundRefresh.get();
        if (running != null && now.isBefore(running.startedAt().plus(STALLED_REFRESH))) {
            return;
        }
        var refresh = new BackgroundRefresh<T>(now, new ArrayList<>());
        if (!backgroundRefresh.compareAndSet(running, refresh)) {
            return;
        }
        if (running != null) {
            LOG.atWarn()
                .addKeyValue(EVENT_NAME, names.event())
                .addKeyValue(EVENT_OUTCOME, "failure")
                .addKeyValue(EVENT_DURATION_NANOS, Duration.between(running.startedAt(), now).toNanos())
                .addKeyValue(EVENT_REASON, "stalled")
                .addKeyValue(names.oldCopyField(), true)
                .log("{} refresh stalled, so another one starts", names.subject());
        }
        boolean started = false;
        try {
            background.execute(() -> refreshInBackground(refresh));
            started = true;
        } finally {
            if (!started) {
                backgroundRefresh.compareAndSet(refresh, null);
            }
        }
    }

    private void refreshInBackground(BackgroundRefresh<T> refresh) {
        try {
            Copy<T> current = copy.get();
            if (current != null && current.servesAt(clock.instant())) {
                return;
            }
            Copy<T> refreshed = refreshed(current, clock.instant());
            synchronized (refreshing) {
                if (backgroundRefresh.get() == refresh) {
                    for (UnaryOperator<T> change : refresh.missedChanges()) {
                        refreshed = refreshed.changed(change);
                    }
                    copy.set(refreshed);
                    backgroundRefresh.set(null);
                    return;
                }
            }
            LOG.atInfo()
                .addKeyValue(EVENT_NAME, names.event())
                .addKeyValue(EVENT_OUTCOME, "unknown")
                .addKeyValue(EVENT_REASON, "replaced")
                .log("{} refresh finished after it was replaced, so its copy is unused", names.subject());
        } finally {
            backgroundRefresh.compareAndSet(refresh, null);
        }
    }

    private Copy<T> refreshed(@Nullable Copy<T> previous, Instant now) {
        long started = System.nanoTime();
        try {
            T value = read.get();
            LOG.atInfo()
                .addKeyValue(EVENT_NAME, names.event())
                .addKeyValue(EVENT_OUTCOME, "success")
                .addKeyValue(EVENT_DURATION_NANOS, System.nanoTime() - started)
                .addKeyValue(names.sizeField(), size.applyAsInt(value))
                .log("{} refreshed", names.subject());
            return new Copy<>(value, now.plus(lifetime));
        } catch (RuntimeException failure) {
            Instant failedAt = clock.instant();
            Copy<T> kept = lifetime.isZero() ? null : previous;
            LOG.atWarn()
                .addKeyValue(EVENT_NAME, names.event())
                .addKeyValue(EVENT_OUTCOME, "failure")
                .addKeyValue(EVENT_DURATION_NANOS, System.nanoTime() - started)
                .addKeyValue(EVENT_REASON, failure.getClass().getSimpleName())
                .addKeyValue("error.cause_type", causeType(failure))
                .addKeyValue(names.oldCopyField(), kept != null)
                .log("{} refresh failed", names.subject());
            if (kept == null) {
                throw failure;
            }
            return new Copy<>(kept.value(), failedAt.plus(RETRY_AFTER_FAILURE));
        }
    }

    private static String causeType(RuntimeException failure) {
        return NestedExceptionUtils.getMostSpecificCause(failure).getClass().getSimpleName();
    }

    /** {@code missedChanges} is guarded by the {@code refreshing} lock. */
    private record BackgroundRefresh<T>(Instant startedAt, List<UnaryOperator<T>> missedChanges) {
    }

    private record Copy<T>(T value, Instant refreshAt) {
        boolean servesAt(Instant time) {
            return time.isBefore(refreshAt);
        }

        Copy<T> changed(UnaryOperator<T> change) {
            return new Copy<>(change.apply(value), refreshAt);
        }
    }
}
