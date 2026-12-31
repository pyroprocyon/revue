package com.revue.content.infrastructure.persistence;

import com.revue.content.application.PublicReviewers;
import com.revue.content.application.PublicSetQueries;
import com.revue.content.application.PublicSetQueries.IndexedSet;
import com.revue.content.application.PublicSetQueries.Reviewer;
import com.revue.content.application.PublicSetService;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.Executor;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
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

    private final RefreshedCopy<Copy> copy;

    @Autowired
    PublicReviewerCopy(
        PublicSetQueries queries,
        Clock clock,
        @Value("${revue.public-reviewers.copy-lifetime}") Duration lifetime) {
        this(queries, clock, lifetime, task -> Thread.ofVirtual().name("reviewer-copy-refresh").start(task));
    }

    PublicReviewerCopy(PublicSetQueries queries, Clock clock, Duration lifetime, Executor background) {
        copy = new RefreshedCopy<>(
            () -> Copy.of(queries.reviewers(PublicSetService.TRIAL_CARD_COUNT)),
            found -> found.reviewers().size(),
            new RefreshedCopy.LogNames(
                "catalog.copy_refresh",
                "Public reviewer copy",
                "catalog.reviewers",
                "catalog.old_copy_served"),
            clock,
            lifetime,
            background);
    }

    @Override
    public Optional<Reviewer> reviewer(String setKey) {
        return Optional.ofNullable(copy.current().byKey().get(setKey));
    }

    @Override
    public Optional<Reviewer> reviewer(long id) {
        return Optional.ofNullable(copy.current().byId().get(id));
    }

    @Override
    public List<IndexedSet> indexedSets() {
        return copy.current().indexedSets();
    }

    @Override
    public List<Reviewer> reviewers() {
        return copy.current().reviewers();
    }

    private record Copy(
        List<Reviewer> reviewers,
        Map<String, Reviewer> byKey,
        Map<Long, Reviewer> byId,
        List<IndexedSet> indexedSets) {

        static Copy of(List<Reviewer> reviewers) {
            return new Copy(
                List.copyOf(reviewers),
                reviewers.stream()
                    .collect(
                        Collectors.toUnmodifiableMap(reviewer -> reviewer.overview().setKey(), Function.identity())),
                reviewers.stream()
                    .collect(Collectors.toUnmodifiableMap(reviewer -> reviewer.overview().id(), Function.identity())),
                reviewers.stream().map(Reviewer::indexed).toList());
        }
    }
}
