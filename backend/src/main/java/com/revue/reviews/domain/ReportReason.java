package com.revue.reviews.domain;

import java.util.Arrays;
import java.util.List;

/** What someone says is wrong with a shared deck. */
public enum ReportReason {
    INSULTS(Urgency.FIRST_REPORT),
    HARMFUL(Urgency.FIRST_REPORT),
    FAKE(Urgency.FIRST_REPORT),
    NOT_THEIRS(Urgency.SEVERAL_REPORTS),
    WRONG_ANSWERS(Urgency.SENDER);

    /** Who hears about a report, and when. Later ones are more urgent. */
    private enum Urgency {
        /** Only the sender, who can correct the cards. */
        SENDER,
        /** The maintainer, once enough people turned the link off. */
        SEVERAL_REPORTS,
        /** The maintainer, in the next email. */
        FIRST_REPORT
    }

    private final Urgency urgency;

    ReportReason(Urgency urgency) {
        this.urgency = urgency;
    }

    public boolean turnsLinkOff() {
        return urgency != Urgency.SENDER;
    }

    public boolean isLessUrgentThan(ReportReason other) {
        return urgency.compareTo(other.urgency) < 0;
    }

    public static List<String> namesForNextEmail() {
        return Arrays.stream(values())
            .filter(reason -> reason.urgency == Urgency.FIRST_REPORT)
            .map(ReportReason::name)
            .toList();
    }
}
