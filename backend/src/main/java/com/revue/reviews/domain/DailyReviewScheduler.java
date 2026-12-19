package com.revue.reviews.domain;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;

/** Daily scheduling policy. This existing profile deliberately has no short-term steps. */
public final class DailyReviewScheduler {
    public static final String PROFILE = "fsrs6-java1.0.0-daily-v1";
    /** The pilot schedules every learner on Philippine calendar days. */
    public static final ZoneId STUDENT_ZONE = ZoneId.of("Asia/Manila");
    private final MemoryModel model;

    public DailyReviewScheduler(MemoryModel model) {
        this.model = model;
    }

    /** Serialized memory state and the learner's next local review date. */
    public record Recommendation(String stateJson, LocalDate reviewDate) {
    }

    /** Schedules the first rating using the learner's local calendar date. */
    public Recommendation firstReview(int modelCardId, ReviewRating rating, Instant reviewedAt, ZoneId studentZone) {
        return recommendation(model.firstReview(modelCardId, rating, modelTime(reviewedAt, studentZone)));
    }

    /** Schedules a later rating from serialized memory state using the local calendar date. */
    public Recommendation nextReview(String stateJson, ReviewRating rating, Instant reviewedAt, ZoneId studentZone) {
        return recommendation(model.nextReview(stateJson, rating, modelTime(reviewedAt, studentZone)));
    }

    /** The chance, from 0 to 1, of recalling the card on that day if it isn't reviewed again. */
    public double recallOn(LocalDate day, MemoryModel.Memory memory) {
        return model.recall(memory, modelTime(day));
    }

    public static LocalDate studyDate(Instant instant) {
        return instant.atZone(STUDENT_ZONE).toLocalDate();
    }

    private static Instant modelTime(Instant reviewedAt, ZoneId zone) {
        return modelTime(reviewedAt.atZone(zone).toLocalDate());
    }

    private static Instant modelTime(LocalDate day) {
        return day.atStartOfDay(ZoneOffset.UTC).toInstant();
    }

    private static Recommendation recommendation(MemoryModel.Prediction prediction) {
        return new Recommendation(prediction.stateJson(), prediction.due().atZone(ZoneOffset.UTC).toLocalDate());
    }
}
