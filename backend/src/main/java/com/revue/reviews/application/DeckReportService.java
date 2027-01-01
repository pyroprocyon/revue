package com.revue.reviews.application;

import com.revue.reviews.application.DeckReportStore.ReportedDeck;
import com.revue.reviews.application.DeckReportStore.Reporter;
import com.revue.reviews.domain.ReportReason;
import java.time.Clock;
import java.util.UUID;
import java.util.function.LongFunction;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Takes reports of shared decks, and turns a link off until the maintainer checks it once enough people agree. */
@Service
public class DeckReportService {
    static final int REPORTS_THAT_TURN_A_LINK_OFF = 3;
    private final LearnerAccess learners;
    private final GuestNetwork guests;
    private final DeckReportStore store;
    private final SharedDeckVisitors visitors;
    private final DeckCheckAlerts alerts;
    private final Clock clock;

    public DeckReportService(
        LearnerAccess learners,
        GuestNetwork guests,
        DeckReportStore store,
        SharedDeckVisitors visitors,
        DeckCheckAlerts alerts,
        Clock clock) {
        this.learners = learners;
        this.guests = guests;
        this.store = store;
        this.visitors = visitors;
        this.alerts = alerts;
        this.clock = clock;
    }

    @Transactional
    public void reportAsStudent(String code, @Nullable String reason) {
        UUID learner = learners.current();
        ReportedDeck deck = reportedDeck(code);
        if (deck.owner().equals(learner)) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION);
        }
        report(deck, knownReason(reason), _ -> Reporter.student(learner));
    }

    @Transactional
    public void reportAsGuest(String code, @Nullable String reason) {
        report(reportedDeck(code), knownReason(reason), deckId -> Reporter.guest(guests.nameFor(deckId)));
    }

    /** A report that changes nothing is answered like any other, so nobody learns what the maintainer decided. */
    private void report(ReportedDeck deck, ReportReason reason, LongFunction<Reporter> reporterOf) {
        if (deck.decided() && reason.turnsLinkOff()) {
            return;
        }
        Reporter reporter = reporterOf.apply(deck.id());
        // A whole campus can share one address, so a later guest must not hide what an earlier one reported.
        if (store.earlierReport(deck.id(), reporter).filter(reason::isLessUrgentThan).isPresent()) {
            return;
        }
        var now = clock.instant();
        store.save(deck.id(), reporter, reason, now);
        if (store.seriousReports(deck.id()) >= REPORTS_THAT_TURN_A_LINK_OFF && store.pauseLink(deck.id(), now)) {
            visitors.showChanges(deck.owner());
            alerts.linkPaused();
        }
    }

    private static ReportReason knownReason(@Nullable String name) {
        try {
            return ReportReason.valueOf(name == null ? "" : name);
        } catch (IllegalArgumentException unknown) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION, unknown);
        }
    }

    private ReportedDeck reportedDeck(String code) {
        return store.lockDeck(code).orElseThrow(() -> new DeckProblem(DeckProblem.Kind.NOT_FOUND));
    }

    /** The sender has read that people reported wrong answers. */
    @Transactional
    public void markWrongAnswersSeen(long deckId) {
        store.markWrongAnswersSeen(learners.current(), deckId);
    }
}
