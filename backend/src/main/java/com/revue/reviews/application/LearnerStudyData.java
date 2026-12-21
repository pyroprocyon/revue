package com.revue.reviews.application;

import java.util.UUID;

/** Removes one learner's study data when their account is erased. */
public interface LearnerStudyData {
    /**
     * Erases decks, cards, saved reviewers, review history and schedules in the caller's transaction. Rows that cascade
     * from the account itself, such as exam dates, stay until the caller deletes it.
     */
    void erase(UUID learner);
}
