package com.revue.reviews.application;

import com.revue.reviews.domain.DailyReviewScheduler;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.LocalDate;
import java.util.UUID;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Turns the public link of a learner's own deck on and off. */
@Service
public class DeckLinkService {
    // Leaves out 0, 1, i, l and o, which look alike when a student reads a code aloud.
    private static final String CODE_CHARACTERS = "abcdefghjkmnpqrstuvwxyz23456789";
    private static final int CODE_LENGTH = 8;
    static final int KEPT_OFF_DECKS_THAT_END_SHARING = 2;
    private final SecureRandom random = new SecureRandom();
    private final LearnerAccess learners;
    private final DeckLinkStore store;
    private final SharedDeckVisitors visitors;
    private final Clock clock;

    public DeckLinkService(LearnerAccess learners, DeckLinkStore store, SharedDeckVisitors visitors, Clock clock) {
        this.learners = learners;
        this.store = store;
        this.visitors = visitors;
        this.clock = clock;
    }

    /** The link's two switches, both required. */
    public record LinkDraft(@Nullable Boolean on, @Nullable Boolean showsTest) {
    }

    public DeckLinkStore.Link link(long deckId) {
        return read(learners.current(), deckId);
    }

    /** Sending the same switches again saves nothing, but visitors are still shown what is saved. */
    @Transactional
    public DeckLinkStore.Link save(long deckId, LinkDraft draft) {
        if (draft.on() == null || draft.showsTest() == null) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION);
        }
        var chosen = new DeckLinkStore.Switches(draft.on(), draft.showsTest());
        UUID learner = learners.lockCurrent();
        var before = read(learner, deckId);
        if (chosen.on() && !before.on()) {
            requireShareable(before);
        }
        visitors.showChanges(learner);
        var saved = new DeckLinkStore.Switches(store.isTurnedOn(learner, deckId), before.showsTest());
        if (chosen.equals(saved)) {
            return before;
        }
        store.save(learner, deckId, newCode(), saved, chosen);
        return read(learner, deckId);
    }

    public DeckLinkStore.Visit visit(String code) {
        return store.visit(learners.current(), code);
    }

    private DeckLinkStore.Link read(UUID learner, long deckId) {
        LocalDate today = DailyReviewScheduler.studyDate(clock.instant());
        return store.link(learner, deckId, today, KEPT_OFF_DECKS_THAT_END_SHARING)
            .orElseThrow(() -> new DeckProblem(DeckProblem.Kind.NOT_FOUND));
    }

    private static void requireShareable(DeckLinkStore.Link link) {
        if (link.blocked() != null) {
            throw new DeckProblem(DeckProblem.Kind.LINK_TAKEN_DOWN);
        }
        if (link.blockedWord() != null) {
            throw DeckProblem.nameNotShareable(link.blockedWord());
        }
    }

    private String newCode() {
        return random.ints(CODE_LENGTH, 0, CODE_CHARACTERS.length())
            .mapToObj(index -> String.valueOf(CODE_CHARACTERS.charAt(index)))
            .collect(Collectors.joining());
    }
}
