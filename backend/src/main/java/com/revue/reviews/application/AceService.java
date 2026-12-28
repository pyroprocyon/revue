package com.revue.reviews.application;

import com.revue.reviews.domain.AceMilestones;
import com.revue.reviews.domain.DailyReviewScheduler;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.TreeMap;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Shows a learner how many cards became Aces, and the day they reached each milestone. */
@Service
public class AceService {
    private static final int DAYS_A_FIRST_ACE_USUALLY_TAKES = 30;
    /** Before this many Aces the page still explains what an Ace is. */
    private static final int ACES_BEFORE_THE_LONGEST_MEMORY = 10;
    private final LearnerAccess learners;
    private final AceStore store;
    private final Clock clock;

    public AceService(LearnerAccess learners, AceStore store, Clock clock) {
        this.learners = learners;
        this.store = store;
        this.clock = clock;
    }

    /** A number of Aces, and the Manila day the learner first held that many. */
    public record Milestone(int aces, LocalDate reachedOn) {
    }

    /**
     * The learner's Aces, with the milestones from the fewest Aces to the most. Aces, cards started and days studied
     * include deleted cards, so they never go down. {@code firstAceExpected} is true while a learner is still in the
     * month a first Ace usually takes. {@code resting} is how many of the Aces won't be asked for a month or more, so
     * it goes up and down. A Joker is a card the learner missed, then got right on a later day.
     */
    public record Aces(
        LocalDate today,
        int count,
        int resting,
        int cardsStarted,
        int daysStudied,
        boolean firstAceExpected,
        List<Milestone> milestones,
        int jokersCaught,
        AceStore.@Nullable Joker bestJoker,
        AceStore.@Nullable LongestMemory longestMemory) {
        public Aces {
            milestones = List.copyOf(milestones);
        }
    }

    @Transactional(readOnly = true)
    public Aces aces() {
        var learner = learners.current();
        var now = clock.instant();
        var today = DailyReviewScheduler.studyDate(now);
        var cards = store.cardHistory(learner);
        var studyDays = store.studyDays(learner, now);
        var reachedOn = new TreeMap<>(AceMilestones.reached(cards.newAcesByDay()));
        var kept = store.keptMilestones(learner);
        // Earlier releases kept other milestones, so a kept one counts for each of today's up to it.
        kept.forEach(
            (aces, day) -> AceMilestones.upTo(aces)
                .forEach(milestone -> reachedOn.merge(milestone, day, AceService::earlier)));
        int mostKnownAces = kept.isEmpty() ? cards.aces() : Math.max(cards.aces(), kept.lastKey());
        var memories = store.memories(learner, mostKnownAces >= ACES_BEFORE_THE_LONGEST_MEMORY);
        var milestones = reachedOn.entrySet()
            .stream()
            .map(milestone -> new Milestone(milestone.getKey(), milestone.getValue()))
            .toList();
        return new Aces(
            today,
            mostKnownAces,
            store.cardsRestingUntil(learner, today.plusDays(AceMilestones.MIN_INTERVAL_DAYS)),
            Math.max(cards.started(), mostKnownAces),
            studyDays.count(),
            isFirstAceExpected(studyDays.first(), today),
            milestones,
            memories.jokersCaught(),
            memories.best(),
            memories.longest());
    }

    private static LocalDate earlier(LocalDate day, LocalDate otherDay) {
        return day.isBefore(otherDay) ? day : otherDay;
    }

    private static boolean isFirstAceExpected(@Nullable LocalDate firstStudyDay, LocalDate today) {
        return firstStudyDay == null || today.isBefore(firstStudyDay.plusDays(DAYS_A_FIRST_ACE_USUALLY_TAKES));
    }
}
