package com.revue.content.application;

import java.time.OffsetDateTime;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** Read port: projections avoid loading entire publication aggregates for public browsing. */
public interface PublicSetQueries {
    /**
     * Public set metadata with its active card count and, on detailed previews, a sample question from cards 2 to 5
     * other than the link image's.
     */
    record Overview(
        long id,
        String setKey,
        String title,
        String description,
        String publisherName,
        String subject,
        long cardCount,
        boolean saveAllowed,
        @Nullable String sampleQuestion) {
    }

    /** A subject and its count of active reviewers eligible to save. */
    record Subject(String subject, long topicCount) {
    }

    /** An active set's key, title, description and the last time its details or cards changed. */
    record IndexedSet(String setKey, String title, String description, OffsetDateTime lastModified) {
    }

    /** An active set's preview, its first active cards and the last time its details or cards changed. */
    record Reviewer(Overview overview, TrialCards firstCards, OffsetDateTime lastModified) {
        public IndexedSet indexed() {
            return new IndexedSet(overview.setKey(), overview.title(), overview.description(), lastModified);
        }
    }

    /** Lists at most limit sets after the alphabetical cursor, with active card counts. */
    List<Overview> list(
        String afterTitle,
        long afterId,
        int limit,
        boolean saveableOnly,
        @Nullable String subject,
        String search);

    List<Subject> subjects();

    List<Overview> onboarding(List<String> keys);

    /** Every active set with at most the requested number of its first active cards, ordered by title. */
    List<Reviewer> reviewers(int firstCardCount);
}
