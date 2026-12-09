package com.revue.content.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.revue.content.application.PublicSetQueries;
import com.revue.content.application.PublicSetQueries.IndexedSet;
import com.revue.content.application.PublicSetQueries.Overview;
import com.revue.content.application.PublicSetQueries.Reviewer;
import com.revue.content.application.TrialCards;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;

/** The copy reads the database once per lifetime, and only when a visitor asks for a reviewer. */
class PublicReviewerCopyTests {

    private static final Instant START = Instant.parse("2026-12-09T05:00:00Z");

    private final AdjustableClock clock = new AdjustableClock();

    private final CountingQueries database = new CountingQueries();

    private final PublicReviewerCopy copy = new PublicReviewerCopy(database, clock, Duration.ofHours(1));

    @Test
    void visitsWithinTheLifetimeIncludingUnknownLinksReadTheDatabaseOnce() {
        database.serve(reviewer(1, "history"), reviewer(2, "nature"));

        assertThat(copy.reviewer("history")).map(found -> found.overview().id()).contains(1L);
        assertThat(copy.reviewer(2)).map(found -> found.overview().setKey()).contains("nature");
        assertThat(copy.reviewer("retired-or-unknown")).isEmpty();
        assertThat(copy.reviewer(99)).isEmpty();
        assertThat(copy.indexedSets()).extracting(IndexedSet::setKey).containsExactly("history", "nature");
        clock.advance(Duration.ofMinutes(59));
        assertThat(copy.reviewer("history")).isPresent();

        assertThat(database.reads).isEqualTo(1);
    }

    @Test
    void theFirstVisitAfterTheLifetimeSeesEditsAndRetirements() {
        database.serve(reviewer(1, "history"), reviewer(2, "nature"));
        copy.reviewer("history");
        database.serve(reviewer(1, "history", "Edited title"));

        clock.advance(Duration.ofHours(1));

        assertThat(copy.reviewer("history")).map(found -> found.overview().title()).contains("Edited title");
        assertThat(copy.reviewer("nature")).isEmpty();
        assertThat(database.reads).isEqualTo(2);
    }

    @Test
    void failedRefreshKeepsTheOldCopyAndRetriesOneMinuteLater() {
        database.serve(reviewer(1, "history"));
        copy.reviewer("history");
        clock.advance(Duration.ofHours(1));
        database.failing = true;

        assertThat(copy.reviewer("history")).isPresent();
        assertThat(copy.reviewer("history")).isPresent();
        assertThat(database.reads).isEqualTo(2);

        database.failing = false;
        database.serve(reviewer(1, "history", "Edited title"));
        clock.advance(Duration.ofMinutes(1));

        assertThat(copy.reviewer("history")).map(found -> found.overview().title()).contains("Edited title");
        assertThat(database.reads).isEqualTo(3);
    }

    @Test
    void failedFirstReadReachesTheVisitorAndTheNextVisitTriesAgain() {
        database.failing = true;

        assertThatThrownBy(() -> copy.reviewer("history")).isInstanceOf(DataAccessResourceFailureException.class);

        database.failing = false;
        database.serve(reviewer(1, "history"));
        assertThat(copy.reviewer("history")).isPresent();
        assertThat(database.reads).isEqualTo(2);
    }

    @Test
    void zeroLifetimeReadsTheDatabaseOnEveryVisit() {
        var uncopied = new PublicReviewerCopy(database, clock, Duration.ZERO);
        database.serve(reviewer(1, "history"));

        uncopied.reviewer("history");
        uncopied.reviewer("history");

        assertThat(database.reads).isEqualTo(2);
    }

    @Test
    void negativeLifetimeIsRejected() {
        Duration negative = Duration.ofSeconds(-1);

        assertThatThrownBy(() -> new PublicReviewerCopy(database, clock, negative))
            .isInstanceOf(IllegalArgumentException.class)
            .hasMessageContaining("copy-lifetime");
    }

    private static Reviewer reviewer(long id, String setKey) {
        return reviewer(id, setKey, "Title " + setKey);
    }

    private static Reviewer reviewer(long id, String setKey, String title) {
        var overview = new Overview(id, setKey, title, "Description", "Revue", "History", 5, false, "First?");
        var cards = new TrialCards(
            title,
            "Revue",
            List.of(new TrialCards.TrialCard("card", "First?", "Answer", null, null)));
        return new Reviewer(overview, cards, OffsetDateTime.of(2026, 12, 1, 0, 0, 0, 0, ZoneOffset.UTC));
    }

    private static final class CountingQueries implements PublicSetQueries {
        private List<Reviewer> reviewers = List.of();
        private int reads;
        private boolean failing;

        void serve(Reviewer... served) {
            reviewers = List.of(served);
        }

        @Override
        public List<Reviewer> reviewers(int firstCardCount) {
            reads++;
            if (failing) {
                throw new DataAccessResourceFailureException("Database asleep");
            }
            return reviewers;
        }

        @Override
        public List<Overview> list(
            String afterTitle,
            long afterId,
            int limit,
            boolean saveableOnly,
            @Nullable String subject,
            String search) {
            throw new UnsupportedOperationException();
        }

        @Override
        public List<Subject> subjects() {
            throw new UnsupportedOperationException();
        }

        @Override
        public List<Overview> onboarding(List<String> keys) {
            throw new UnsupportedOperationException();
        }
    }

    private static final class AdjustableClock extends Clock {
        private Instant now = START;

        void advance(Duration duration) {
            now = now.plus(duration);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
