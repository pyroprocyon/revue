package com.revue.funnel.domain;

import java.time.LocalDate;
import java.util.Locale;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;

/** What one total counts: a step on a Manila day, with its reviewer and the tag of the link that led there. */
public record CountedStep(LocalDate day, FunnelStep step, String reviewer, String tag) {
    public static final String NO_REVIEWER = "";
    public static final String NO_TAG = "none";
    public static final String UNKNOWN_TAG = "unknown";
    private static final Pattern POSSIBLE_REVIEWER = Pattern.compile("[a-z0-9-]{1,100}");
    private static final Pattern POSSIBLE_TAG = Pattern.compile("[a-z0-9][a-z0-9-]{0,23}");

    /** Accepts any text from a page, because an odd link must never refuse a visitor. */
    public static CountedStep of(LocalDate day, FunnelStep step, @Nullable String reviewer, @Nullable String tag) {
        return new CountedStep(day, step, knownReviewer(reviewer), knownTag(tag));
    }

    public CountedStep withoutDetails() {
        return new CountedStep(day, step, NO_REVIEWER, UNKNOWN_TAG);
    }

    private static String knownReviewer(@Nullable String reviewer) {
        return reviewer != null && POSSIBLE_REVIEWER.matcher(reviewer).matches() ? reviewer : NO_REVIEWER;
    }

    private static String knownTag(@Nullable String tag) {
        if (tag == null || tag.isBlank()) {
            return NO_TAG;
        }
        String lowerCase = tag.toLowerCase(Locale.ROOT);
        return POSSIBLE_TAG.matcher(lowerCase).matches() ? lowerCase : UNKNOWN_TAG;
    }
}
