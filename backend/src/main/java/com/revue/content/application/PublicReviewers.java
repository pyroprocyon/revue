package com.revue.content.application;

import com.revue.content.application.PublicSetQueries.IndexedSet;
import com.revue.content.application.PublicSetQueries.Reviewer;
import java.util.List;
import java.util.Optional;

/** Read port for one active reviewer's preview and trial, and for the list of every active reviewer. */
public interface PublicReviewers {
    /** Finds an active reviewer by its stable key. */
    Optional<Reviewer> reviewer(String setKey);

    /** Finds an active reviewer by its permanent public identifier. */
    Optional<Reviewer> reviewer(long id);

    /** Every active reviewer, ordered by title like the catalog. */
    List<IndexedSet> indexedSets();

    /** Every active reviewer with its preview and trial, ordered by title like the catalog. */
    List<Reviewer> reviewers();
}
