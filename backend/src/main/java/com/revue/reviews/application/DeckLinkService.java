package com.revue.reviews.application;

import com.revue.reviews.domain.DailyReviewScheduler;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.LocalDate;
import java.util.Optional;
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
        boolean on = draft.on();
        boolean showsTest = draft.showsTest();
        UUID learner = learners.lockCurrent();
        var before = read(learner, deckId);
        if (on && before.takenDown()) {
            throw new DeckProblem(DeckProblem.Kind.LINK_TAKEN_DOWN);
        }
        visitors.showChanges(learner);
        if (on == before.on() && showsTest == before.showsTest()) {
            return before;
        }
        store.save(learner, deckId, newCode(), before, on, showsTest);
        return read(learner, deckId);
    }

    /** The learner's own deck behind a link, and empty for someone else's. */
    public Optional<Long> ownDeck(String code) {
        return store.ownDeck(learners.current(), code);
    }

    private DeckLinkStore.Link read(UUID learner, long deckId) {
        LocalDate today = DailyReviewScheduler.studyDate(clock.instant());
        return store.link(learner, deckId, today).orElseThrow(() -> new DeckProblem(DeckProblem.Kind.NOT_FOUND));
    }

    private String newCode() {
        return random.ints(CODE_LENGTH, 0, CODE_CHARACTERS.length())
            .mapToObj(index -> String.valueOf(CODE_CHARACTERS.charAt(index)))
            .collect(Collectors.joining());
    }
}
