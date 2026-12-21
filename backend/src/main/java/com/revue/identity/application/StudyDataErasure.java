package com.revue.identity.application;

import java.util.UUID;

/** Lets the account purge erase study data without identity knowing its tables. */
public interface StudyDataErasure {
    /** Joins the caller's transaction, so the account and its study data disappear together. */
    void eraseStudyData(UUID learner);
}
