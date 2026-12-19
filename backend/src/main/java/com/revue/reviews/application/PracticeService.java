package com.revue.reviews.application;

import com.revue.reviews.domain.DailyReviewScheduler;
import com.revue.reviews.domain.PracticeOutcome;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;

/**
 * Focus Practice. Practice is unscheduled, so its reads stay off the review queue, which can initialize missing
 * schedules, and its one write is a log of the cards a learner revealed or skipped.
 */
@Service
public class PracticeService {
    public static final int MAX_PRACTICE_CARDS = 5;
    /** Nothing else slows this log down, so the limit stops one account or script from filling the database. */
    public static final int MAX_LOGGED_PER_DAY = 1_000;
    private final LearnerAccess learners;
    private final PracticeStore practice;
    private final DeckStore decks;
    private final Clock clock;

    public PracticeService(LearnerAccess learners, PracticeStore practice, DeckStore decks, Clock clock) {
        this.learners = learners;
        this.practice = practice;
        this.decks = decks;
        this.clock = clock;
    }

    /** Up to five cards to suggest, in deck order. */
    public record Suggestions(List<PracticeStore.Suggestion> items) {
        public Suggestions {
            items = List.copyOf(items);
        }
    }

    public Suggestions suggestions(long deckId) {
        UUID learner = learners.current();
        List<PracticeStore.Suggestion> items = practice.suggestions(learner, deckId, MAX_PRACTICE_CARDS);
        if (items.isEmpty() && !decks.ownsDeck(learner, deckId)) {
            throw notFound();
        }
        return new Suggestions(items);
    }

    public DeckStore.Card card(long deckId, long cardId) {
        return practice.card(learners.current(), deckId, cardId).orElseThrow(PracticeService::notFound);
    }

    /** A revealed or skipped card as the browser reports it, before it is checked. */
    public record PracticeDraft(
        @Nullable Integer contentVersion,
        @Nullable String outcome,
        @Nullable Long revealMs,
        @Nullable Boolean answerTyped) {
    }

    /**
     * Logs one revealed or skipped card, or nothing past the daily limit. Unlike other learner writes it takes no
     * learner lock: the row changes no study state, and the lock would make it wait behind a rating. Two requests at
     * once can pass the limit by a row or two.
     */
    public void log(long deckId, long cardId, PracticeDraft draft) {
        PracticeOutcome outcome = outcome(draft.outcome());
        if (draft.contentVersion() == null || draft.contentVersion() < 1) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_PRACTICE);
        }
        UUID learner = learners.current();
        Instant now = clock.instant();
        LocalDate today = DailyReviewScheduler.studyDate(now);
        if (practice.loggedBetween(learner, startOf(today), startOf(today.plusDays(1))) >= MAX_LOGGED_PER_DAY) {
            return;
        }
        boolean revealed = outcome == PracticeOutcome.REVEALED;
        var entry = new PracticeStore.LogEntry(
            now,
            draft.contentVersion(),
            outcome,
            revealed ? AnswerTimes.storedMs(draft.revealMs()) : null,
            revealed ? draft.answerTyped() : null);
        if (!practice.log(learner, deckId, cardId, entry)) {
            throw notFound();
        }
    }

    private static PracticeOutcome outcome(@Nullable String name) {
        return Arrays.stream(PracticeOutcome.values())
            .filter(outcome -> outcome.name().equals(name))
            .findFirst()
            .orElseThrow(() -> new DeckProblem(DeckProblem.Kind.INVALID_PRACTICE));
    }

    private static Instant startOf(LocalDate day) {
        return day.atStartOfDay(DailyReviewScheduler.STUDENT_ZONE).toInstant();
    }

    private static DeckProblem notFound() {
        return new DeckProblem(DeckProblem.Kind.NOT_FOUND);
    }
}
