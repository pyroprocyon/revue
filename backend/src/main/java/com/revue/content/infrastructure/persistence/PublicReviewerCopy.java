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
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Component;

/**
 * Keeps every active public reviewer's preview and first trial cards in memory, so signed-out visits to a reviewer's
 * page, its trial and the sitemap don't wake the database. A new process starts without a copy, so a publication that
 * commits before the deploy shows once the deploy finishes.
 *
 * <p>The copy refreshes on the first visit after it is older than its lifetime, with no background job, so nothing
 * reads the database without a visitor. Until then, a reviewer published, edited, retired or made saveable while the
 * process runs keeps its old page and trial, although the reviewer list, which reads the database, already shows the
 * change.
 */
@Component
class PublicReviewerCopy implements PublicReviewers {

    private static final Logger LOG = LoggerFactory.getLogger(PublicReviewerCopy.class);

    private static final Duration RETRY_AFTER_FAILURE = Duration.ofMinutes(1);

    private static final String EVENT_NAME = "event.name";

    private static final String EVENT_OUTCOME = "event.outcome";

    private static final String REFRESH_EVENT = "catalog.copy_refresh";

    private final PublicSetQueries queries;

    private final Clock clock;

    private final Duration lifetime;

    private final Object refreshing = new Object();

    private final AtomicReference<@Nullable Copy> copy = new AtomicReference<>();

    PublicReviewerCopy(
        PublicSetQueries queries,
        Clock clock,
        @Value("${revue.public-reviewers.copy-lifetime}") Duration lifetime) {
        if (lifetime.isNegative()) {
            throw new IllegalArgumentException("revue.public-reviewers.copy-lifetime must not be negative");
        }
        this.queries = queries;
        this.clock = clock;
        this.lifetime = lifetime;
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

    private Copy current() {
        Copy current = copy.get();
        if (current != null && current.servesAt(clock.instant())) {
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

    private Copy refreshed(@Nullable Copy previous, Instant now) {
        try {
            var reviewers = queries.reviewers(PublicSetService.TRIAL_CARD_COUNT);
            LOG.atInfo()
                .addKeyValue(EVENT_NAME, REFRESH_EVENT)
                .addKeyValue(EVENT_OUTCOME, "success")
                .addKeyValue("catalog.reviewers", reviewers.size())
                .log("Public reviewer copy refreshed");
            return Copy.of(reviewers, now.plus(lifetime));
        } catch (DataAccessException failure) {
            LOG.atWarn()
                .addKeyValue(EVENT_NAME, REFRESH_EVENT)
                .addKeyValue(EVENT_OUTCOME, "failure")
                .addKeyValue("event.reason", failure.getClass().getSimpleName())
                .addKeyValue("error.cause_type", failure.getMostSpecificCause().getClass().getSimpleName())
                .addKeyValue("catalog.old_copy_served", previous != null)
                .log("Public reviewer copy refresh failed");
            if (previous == null) {
                throw failure;
            }
            return previous.servingUntil(now.plus(RETRY_AFTER_FAILURE));
        }
    }

    private record Copy(
        Map<String, Reviewer> byKey,
        Map<Long, Reviewer> byId,
        List<IndexedSet> indexedSets,
        Instant refreshAt) {

        static Copy of(List<Reviewer> reviewers, Instant refreshAt) {
            return new Copy(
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
            return new Copy(byKey, byId, indexedSets, time);
        }
    }
}
