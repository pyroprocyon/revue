package com.revue.content.infrastructure.persistence;

import com.revue.content.application.PublicReviewers;
import com.revue.content.application.PublicSetQueries;
import com.revue.content.application.PublicSetQueries.IndexedSet;
import com.revue.content.application.PublicSetQueries.Reviewer;
import com.revue.content.application.PublicSetService;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.NestedExceptionUtils;
import org.springframework.stereotype.Component;

/**
 * Keeps every active public reviewer's preview and first trial cards in memory, so signed-out visits to a reviewer's
 * page, its trial, the sitemap and the public reviewer list read the database at most once per copy lifetime. A new
 * process starts without a copy, so a publication that commits before the deploy shows once the deploy finishes.
 *
 * <p>The first visit after the copy is older than its lifetime starts a refresh, with no scheduled job, so nothing
 * reads the database without a visitor. That visit and any during the refresh get the old copy, so none of them waits
 * for a paused database to wake. Until the refresh finishes, a reviewer published, edited, retired or made saveable
 * while the process runs keeps its old page, trial and place on the public list, although the signed-in catalog, which
 * reads the database, already shows the change. Without a copy, or with a zero lifetime, the visit itself reads the
 * database.
 */
@Component
class PublicReviewerCopy implements PublicReviewers {

    private static final Logger LOG = LoggerFactory.getLogger(PublicReviewerCopy.class);

    private static final Duration RETRY_AFTER_FAILURE = Duration.ofMinutes(1);

    // The JDBC driver sets no read timeout, so a connection that stalls mid-read could otherwise block every later
    // refresh until a restart.
    private static final Duration STALLED_REFRESH = Duration.ofMinutes(5);

    private static final String EVENT_NAME = "event.name";

    private static final String EVENT_OUTCOME = "event.outcome";

    private static final String EVENT_DURATION_NANOS = "event.duration";

    private static final String EVENT_REASON = "event.reason";

    private static final String REFRESH_EVENT = "catalog.copy_refresh";

    private final PublicSetQueries queries;

    private final Clock clock;

    private final Duration lifetime;

    private final Executor background;

    private final Object refreshing = new Object();

    private final AtomicReference<@Nullable BackgroundRefresh> backgroundRefresh = new AtomicReference<>();

    private final AtomicReference<@Nullable Copy> copy = new AtomicReference<>();

    @Autowired
    PublicReviewerCopy(
        PublicSetQueries queries,
        Clock clock,
        @Value("${revue.public-reviewers.copy-lifetime}") Duration lifetime) {
        this(queries, clock, lifetime, task -> Thread.ofVirtual().name("reviewer-copy-refresh").start(task));
    }

    PublicReviewerCopy(PublicSetQueries queries, Clock clock, Duration lifetime, Executor background) {
        if (lifetime.isNegative()) {
            throw new IllegalArgumentException("revue.public-reviewers.copy-lifetime must not be negative");
        }
        this.queries = queries;
        this.clock = clock;
        this.lifetime = lifetime;
        this.background = background;
    }

    @Override
    public Optional<Reviewer> reviewer(String setKey) {
        return Optional.ofNullable(current().byKey().get(setKey));
    }

    @Override
    public Optional<Reviewer> reviewer(long id) {
        return Optional.ofNullable(current().byId().get(id));
    }

    @Override
    public List<IndexedSet> indexedSets() {
        return current().indexedSets();
    }

    @Override
    public List<Reviewer> reviewers() {
        return current().reviewers();
    }

    private Copy current() {
        Copy current = copy.get();
        if (current != null && current.servesAt(clock.instant())) {
            return current;
        }
        if (current != null && !lifetime.isZero()) {
            refreshInBackground(clock.instant());
            return current;
        }
        synchronized (refreshing) {
            current = copy.get();
            Instant now = clock.instant();
            if (current == null || !current.servesAt(now)) {
                current = refreshed(current, now);
                copy.set(current);
            }
            return current;
        }
    }

    private void refreshInBackground(Instant now) {
        BackgroundRefresh running = backgroundRefresh.get();
        if (running != null && now.isBefore(running.startedAt().plus(STALLED_REFRESH))) {
            return;
        }
        var refresh = new BackgroundRefresh(now);
        if (!backgroundRefresh.compareAndSet(running, refresh)) {
            return;
        }
        if (running != null) {
            LOG.atWarn()
                .addKeyValue(EVENT_NAME, REFRESH_EVENT)
                .addKeyValue(EVENT_OUTCOME, "failure")
                .addKeyValue(EVENT_DURATION_NANOS, Duration.between(running.startedAt(), now).toNanos())
                .addKeyValue(EVENT_REASON, "stalled")
                .addKeyValue("catalog.old_copy_served", true)
                .log("Public reviewer copy refresh stalled, so another one starts");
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

    private void refreshInBackground(BackgroundRefresh refresh) {
        try {
            Copy current = copy.get();
            if (current != null && current.servesAt(clock.instant())) {
                return;
            }
            Copy refreshed = refreshed(current, clock.instant());
            synchronized (refreshing) {
                if (backgroundRefresh.get() == refresh) {
                    copy.set(refreshed);
                    return;
                }
            }
            LOG.atInfo()
                .addKeyValue(EVENT_NAME, REFRESH_EVENT)
                .addKeyValue(EVENT_OUTCOME, "unknown")
                .addKeyValue(EVENT_REASON, "replaced")
                .log("A stalled reviewer copy refresh finished after another replaced it, so its copy is unused");
        } finally {
            backgroundRefresh.compareAndSet(refresh, null);
        }
    }

    private Copy refreshed(@Nullable Copy previous, Instant now) {
        long started = System.nanoTime();
        try {
            var reviewers = queries.reviewers(PublicSetService.TRIAL_CARD_COUNT);
            Copy fresh = Copy.of(reviewers, now.plus(lifetime));
            LOG.atInfo()
                .addKeyValue(EVENT_NAME, REFRESH_EVENT)
                .addKeyValue(EVENT_OUTCOME, "success")
                .addKeyValue(EVENT_DURATION_NANOS, System.nanoTime() - started)
                .addKeyValue("catalog.reviewers", reviewers.size())
                .log("Public reviewer copy refreshed");
            return fresh;
        } catch (RuntimeException failure) {
            Instant failedAt = clock.instant();
            Copy kept = lifetime.isZero() ? null : previous;
            LOG.atWarn()
                .addKeyValue(EVENT_NAME, REFRESH_EVENT)
                .addKeyValue(EVENT_OUTCOME, "failure")
                .addKeyValue(EVENT_DURATION_NANOS, System.nanoTime() - started)
                .addKeyValue(EVENT_REASON, failure.getClass().getSimpleName())
                .addKeyValue("error.cause_type", causeType(failure))
                .addKeyValue("catalog.old_copy_served", kept != null)
                .log("Public reviewer copy refresh failed");
            if (kept == null) {
                throw failure;
            }
            return kept.servingUntil(failedAt.plus(RETRY_AFTER_FAILURE));
        }
    }

    private static String causeType(RuntimeException failure) {
        return NestedExceptionUtils.getMostSpecificCause(failure).getClass().getSimpleName();
    }

    private record BackgroundRefresh(Instant startedAt) {
    }

    private record Copy(
        List<Reviewer> reviewers,
        Map<String, Reviewer> byKey,
        Map<Long, Reviewer> byId,
        List<IndexedSet> indexedSets,
        Instant refreshAt) {

        static Copy of(List<Reviewer> reviewers, Instant refreshAt) {
            return new Copy(
                List.copyOf(reviewers),
                reviewers.stream()
                    .collect(
                        Collectors.toUnmodifiableMap(reviewer -> reviewer.overview().setKey(), Function.identity())),
                reviewers.stream()
                    .collect(Collectors.toUnmodifiableMap(reviewer -> reviewer.overview().id(), Function.identity())),
                reviewers.stream().map(Reviewer::indexed).toList(),
                refreshAt);
        }

        boolean servesAt(Instant time) {
            return time.isBefore(refreshAt);
        }

        Copy servingUntil(Instant time) {
            return new Copy(reviewers, byKey, byId, indexedSets, time);
        }
    }
}
