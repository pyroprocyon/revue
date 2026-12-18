package com.revue.reviews.domain;

/** The name a learner gives a dated exam. */
public record ExamName(String value) {
    public static final int MAX_LENGTH = 60;

    public ExamName {
        value = LearnerText.required(value, MAX_LENGTH);
    }
}
