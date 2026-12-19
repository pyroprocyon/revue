package com.revue.content.application;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.TreeMap;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;

/** Serves published set summaries and complete five-card trials to guests. */
@Service
public class PublicSetService {
    public static final int TRIAL_CARD_COUNT = 5;
    private static final Pattern SHARE_CODE = Pattern.compile("[0-9a-z]{1,13}");
    private static final String STARTER_GROUP = "Start here";
    private static final List<String> STARTER_KEYS = List
        .of("tag-ulan-na", "totoo-ba-yan", "watawat-at-lupang-hinirang");
    private final PublicSetQueries queries;
    private final PublicReviewers reviewers;

    public PublicSetService(PublicSetQueries queries, PublicReviewers reviewers) {
        this.queries = queries;
        this.reviewers = reviewers;
    }

    public CatalogPage list(
        @Nullable String after,
        int limit,
        boolean publishedOnly,
        @Nullable String subject,
        String search) {
        if (limit < 1 || limit > 100) {
            throw new IllegalArgumentException("Page size must be between 1 and 100");
        }
        var cursor = CatalogCursor.parse(after);
        if (search.indexOf('\0') >= 0) {
            throw new IllegalArgumentException("Invalid catalog search");
        }
        var rows = queries.list(cursor.title(), cursor.id(), limit + 1, publishedOnly, subject, search);
        var visible = rows.stream().limit(limit).toList();
        String next = null;
        if (rows.size() > limit) {
            var last = visible.getLast();
            next = new CatalogCursor(last.title(), last.id()).encode();
        }
        return new CatalogPage(visible.stream().map(PublicSetService::summaryOf).toList(), next);
    }

    public List<PublicSetQueries.Subject> subjects() {
        return queries.subjects();
    }

    public List<PublicSetQueries.IndexedSet> indexedSets() {
        return reviewers.indexedSets();
    }

    public List<ReviewerGroup> groups() {
        var starterOrNot = reviewers.reviewers()
            .stream()
            .map(PublicSetQueries.Reviewer::overview)
            .collect(Collectors.partitioningBy(PublicSetService::isStarter));
        var bySubject = starterOrNot.get(false)
            .stream()
            .collect(Collectors.groupingBy(PublicSetQueries.Overview::subject, TreeMap::new, Collectors.toList()));
        var groups = new ArrayList<ReviewerGroup>();
        var starters = starterOrNot.get(true);
        if (!starters.isEmpty()) {
            groups.add(groupOf(STARTER_GROUP, starters));
        }
        bySubject.forEach((subject, sets) -> groups.add(groupOf(subject, sets)));
        return List.copyOf(groups);
    }

    public List<PublicSetSummary> starters() {
        return reviewers.reviewers()
            .stream()
            .map(PublicSetQueries.Reviewer::overview)
            .filter(PublicSetService::isStarter)
            .map(PublicSetService::summaryOf)
            .toList();
    }

    private static boolean isStarter(PublicSetQueries.Overview set) {
        return !set.saveAllowed() && STARTER_KEYS.contains(set.setKey());
    }

    private static ReviewerGroup groupOf(String title, List<PublicSetQueries.Overview> sets) {
        return new ReviewerGroup(title, sets.stream().map(PublicSetService::summaryOf).toList());
    }

    public Optional<PublicSetSummary.Preview> summary(String setKey) {
        return reviewers.reviewer(setKey).map(PublicSetService::previewOf);
    }

    /** Resolves a canonical short code to an active public set. */
    public Optional<PublicSetSummary.Preview> summaryByShareCode(String code) {
        if (!SHARE_CODE.matcher(code).matches()) {
            return Optional.empty();
        }
        try {
            long id = Long.parseLong(code, 36);
            if (id <= 0 || !Long.toString(id, 36).equals(code)) {
                return Optional.empty();
            }
            return reviewers.reviewer(id).map(PublicSetService::previewOf);
        } catch (NumberFormatException _) {
            return Optional.empty();
        }
    }

    /** Returns a trial only when the set has the full required number of cards. */
    public Optional<TrialCards> trialCards(String setKey) {
        return reviewers.reviewer(setKey)
            .map(PublicSetQueries.Reviewer::firstCards)
            .filter(trial -> trial.cards().size() == TRIAL_CARD_COUNT);
    }

    public Optional<LinkTeaser> linkTeaser(String setKey) {
        return reviewers.reviewer(setKey).map(LinkTeaser::of);
    }

    private static PublicSetSummary summaryOf(PublicSetQueries.Overview set) {
        return new PublicSetSummary(
            set.setKey(),
            set.title(),
            set.description(),
            set.publisherName(),
            set.subject(),
            set.cardCount(),
            set.cardCount() >= TRIAL_CARD_COUNT,
            Long.toString(set.id(), 36),
            set.saveAllowed());
    }

    private static PublicSetSummary.Preview previewOf(PublicSetQueries.Reviewer reviewer) {
        var set = reviewer.overview();
        var summary = summaryOf(set);
        return new PublicSetSummary.Preview(
            summary,
            summary.trialAvailable() ? set.sampleQuestion() : null,
            LinkTeaser.of(reviewer));
    }
}
