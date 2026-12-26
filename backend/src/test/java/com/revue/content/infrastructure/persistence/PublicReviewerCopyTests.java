package com.revue.content.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;

import com.revue.content.application.PublicSetQueries;
import com.revue.content.application.PublicSetQueries.IndexedSet;
import com.revue.content.application.PublicSetQueries.Overview;
import com.revue.content.application.PublicSetQueries.Reviewer;
import com.revue.content.application.TrialCards;
import java.io.Serial;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executor;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;

/**
 * The copy reads the database once per lifetime, and only when a visitor asks for a reviewer. Once a copy exists, no
 * visitor waits for that read.
 */
class PublicReviewerCopyTests {

    private static final Instant START = Instant.parse("2026-12-09T05:00:00Z");

    private final AdjustableClock clock = new AdjustableClock();

    private final CountingQueries database = new CountingQueries();

    private final QueuedTasks background = new QueuedTasks();

    private final PublicReviewerCopy copy = new PublicReviewerCopy(database, clock, Duration.ofHours(1), background);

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
    void visitsAfterTheLifetimeGetTheOldCopyAtOnceAndLaterVisitsSeeEditsAndRetirements() {
        database.serve(reviewer(1, "history"), reviewer(2, "nature"));
        copy.reviewer("history");
        database.serve(reviewer(1, "history", "Edited title"));
        clock.advance(Duration.ofHours(1));

        assertThat(copy.reviewer("history")).map(found -> found.overview().title()).contains("Title history");
        assertThat(copy.reviewer("nature")).isPresent();
        assertThat(database.reads).isEqualTo(1);
        assertThat(background.waiting()).isEqualTo(1);

        background.runAll();

        assertThat(copy.reviewer("history")).map(found -> found.overview().title()).contains("Edited title");
        assertThat(copy.reviewer("nature")).isEmpty();
        assertThat(database.reads).isEqualTo(2);
        assertThat(background.waiting()).isZero();
    }

    @Test
    void failedRefreshKeepsTheOldCopyAndRetriesOneMinuteLater() {
        database.serve(reviewer(1, "history"));
        copy.reviewer("history");
        clock.advance(Duration.ofHours(1));
        database.failing = true;

        assertThat(copy.reviewer("history")).isPresent();
        background.runAll();
        assertThat(copy.reviewer("history")).isPresent();
        assertThat(background.waiting()).isZero();
        assertThat(database.reads).isEqualTo(2);

        database.failing = false;
        database.serve(reviewer(1, "history", "Edited title"));
        clock.advance(Duration.ofMinutes(1));

        assertThat(copy.reviewer("history")).map(found -> found.overview().title()).contains("Title history");
        background.runAll();
        assertThat(copy.reviewer("history")).map(found -> found.overview().title()).contains("Edited title");
        assertThat(database.reads).isEqualTo(3);
    }

    @Test
    void anUnexpectedRefreshFailureKeepsTheOldCopyInsteadOfRetryingOnEveryVisit() {
        database.serve(reviewer(1, "history"));
        copy.reviewer("history");
        clock.advance(Duration.ofHours(1));
        database.unexpectedFailure = true;

        copy.reviewer("history");
        background.runAll();
        assertThat(copy.reviewer("history")).isPresent();
        assertThat(copy.reviewer("history")).isPresent();

        assertThat(background.waiting()).isZero();
        assertThat(database.reads).isEqualTo(2);
    }

    @Test
    void visitsDuringTheRefreshStartNoSecondRead() {
        database.serve(reviewer(1, "history"));
        copy.reviewer("history");
        clock.advance(Duration.ofHours(1));

        copy.reviewer("history");
        copy.indexedSets();
        copy.reviewer(1);

        assertThat(background.waiting()).isEqualTo(1);
        background.runAll();
        assertThat(database.reads).isEqualTo(2);
    }

    @Test
    void stalledRefreshStopsBlockingAfterFiveMinutesAndCannotReplaceTheNewerCopy() {
        database.serve(reviewer(1, "history"));
        copy.reviewer("history");
        clock.advance(Duration.ofHours(1));
        copy.reviewer("history");
        clock.advance(Duration.ofMinutes(4));
        copy.reviewer("history");
        assertThat(background.waiting()).isEqualTo(1);

        clock.advance(Duration.ofMinutes(1));
        copy.reviewer("history");
        assertThat(background.waiting()).isEqualTo(2);
        database.serve(reviewer(1, "history", "Newer title"));
        background.runNewest();
        database.serve(reviewer(1, "history", "Stalled title"));
        background.runAll();

        assertThat(copy.reviewer("history")).map(found -> found.overview().title()).contains("Newer title");
        assertThat(database.reads).isEqualTo(2);
    }

    @Test
    void stalledRefreshThatFinishesFirstLeavesTheCopyToTheRefreshThatReplacedIt() {
        database.serve(reviewer(1, "history"));
        copy.reviewer("history");
        clock.advance(Duration.ofHours(1));
        copy.reviewer("history");
        clock.advance(Duration.ofMinutes(5));
        copy.reviewer("history");
        database.serve(reviewer(1, "history", "Stalled title"));

        background.runOldest();

        assertThat(copy.reviewer("history")).map(found -> found.overview().title()).contains("Title history");
        assertThat(background.waiting()).isEqualTo(1);
        database.serve(reviewer(1, "history", "Newer title"));
        background.runAll();
        assertThat(copy.reviewer("history")).map(found -> found.overview().title()).contains("Newer title");
        assertThat(database.reads).isEqualTo(3);
    }

    @Test
    void refreshThatCannotStartLetsTheNextVisitTryAgain() {
        var unreliable = new UnreliableTasks(background);
        var copied = new PublicReviewerCopy(database, clock, Duration.ofHours(1), unreliable);
        database.serve(reviewer(1, "history"));
        copied.reviewer("history");
        clock.advance(Duration.ofHours(1));
        unreliable.rejectNext = true;

        assertThatThrownBy(() -> copied.reviewer("history")).isInstanceOf(ThreadStartFailure.class);
        copied.reviewer("history");

        assertThat(background.waiting()).isEqualTo(1);
    }

    @Test
    void retryMinuteStartsWhenTheRefreshFails() {
        database.serve(reviewer(1, "history"));
        copy.reviewer("history");
        clock.advance(Duration.ofHours(1));
        database.failing = true;
        database.duringRead = () -> clock.advance(Duration.ofMinutes(2));

        copy.reviewer("history");
        background.runAll();
        clock.advance(Duration.ofSeconds(59));
        copy.reviewer("history");

        assertThat(background.waiting()).isZero();
        assertThat(database.reads).isEqualTo(2);
    }

    @Test
    void reviewersKeepTheCatalogOrder() {
        database.serve(reviewer(2, "nature", "A nature title"), reviewer(1, "history", "B history title"));

        assertThat(copy.reviewers()).extracting(found -> found.overview().setKey())
            .containsExactly("nature", "history");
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
        var uncopied = new PublicReviewerCopy(database, clock, Duration.ZERO, background);
        database.serve(reviewer(1, "history"));

        uncopied.reviewer("history");
        uncopied.reviewer("history");

        assertThat(database.reads).isEqualTo(2);
        assertThat(background.waiting()).isZero();
    }

    @Test
    void zeroLifetimeNeverServesTheOldCopyWhenReadsFail() {
        var uncopied = new PublicReviewerCopy(database, clock, Duration.ZERO, background);
        database.serve(reviewer(1, "history"));
        uncopied.reviewer("history");
        database.failing = true;

        assertThatThrownBy(() -> uncopied.reviewer("history")).isInstanceOf(DataAccessResourceFailureException.class);

        database.failing = false;
        database.serve(reviewer(1, "history"), reviewer(2, "nature"));
        assertThat(uncopied.reviewer("nature")).isPresent();
        assertThat(database.reads).isEqualTo(3);
    }

    @Test
    void visitorsWhoArriveDuringTheRefreshUseItsResult() throws Exception {
        database.serve(reviewer(1, "history"));
        database.holdReads();
        var first = new FutureTask<>(() -> copy.reviewer("history"));
        var second = new FutureTask<>(() -> copy.reviewer("history"));
        try {
            Thread.ofPlatform().start(first);
            database.awaitReadStarted();
            Thread waiting = Thread.ofPlatform().start(second);
            await().pollInterval(Duration.ofMillis(5))
                .atMost(Duration.ofSeconds(1))
                .until(() -> waiting.getState() == Thread.State.BLOCKED);
        } finally {
            database.releaseReads();
        }

        assertThat(first.get(1, TimeUnit.SECONDS)).isPresent();
        assertThat(second.get(1, TimeUnit.SECONDS)).isPresent();
        assertThat(database.reads).isEqualTo(1);
    }

    @Test
    void negativeLifetimeIsRejected() {
        Duration negative = Duration.ofSeconds(-1);

        assertThatThrownBy(() -> new PublicReviewerCopy(database, clock, negative, background))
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
            overview.shareCode(),
            false,
            List.of(new TrialCards.TrialCard("card", "First?", "Answer", null, null)));
        return new Reviewer(overview, cards, OffsetDateTime.of(2026, 12, 1, 0, 0, 0, 0, ZoneOffset.UTC));
    }

    private static final class CountingQueries implements PublicSetQueries {
        private final CountDownLatch readStarted = new CountDownLatch(1);
        private CountDownLatch readRelease = new CountDownLatch(0);
        private List<Reviewer> reviewers = List.of();
        private int reads;
        private boolean failing;
        private boolean unexpectedFailure;
        private Runnable duringRead = () -> {
        };

        void serve(Reviewer... served) {
            reviewers = List.of(served);
        }

        void holdReads() {
            readRelease = new CountDownLatch(1);
        }

        void releaseReads() {
            readRelease.countDown();
        }

        void awaitReadStarted() throws InterruptedException {
            assertThat(readStarted.await(1, TimeUnit.SECONDS)).isTrue();
        }

        @Override
        public List<Reviewer> reviewers(int firstCardCount) {
            reads++;
            duringRead.run();
            readStarted.countDown();
            awaitRelease();
            if (failing) {
                throw new DataAccessResourceFailureException("Database asleep");
            }
            if (unexpectedFailure) {
                throw new IllegalStateException("Unreadable reviewer row");
            }
            return reviewers;
        }

        private void awaitRelease() {
            try {
                if (!readRelease.await(5, TimeUnit.SECONDS)) {
                    throw new IllegalStateException("The test never released the held read");
                }
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException(interrupted);
            }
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

    }

    private static final class QueuedTasks implements Executor {
        private final Deque<Runnable> tasks = new ArrayDeque<>();

        @Override
        public void execute(Runnable task) {
            tasks.add(task);
        }

        int waiting() {
            return tasks.size();
        }

        void runAll() {
            for (Runnable task = tasks.poll(); task != null; task = tasks.poll()) {
                task.run();
            }
        }

        void runNewest() {
            tasks.removeLast().run();
        }

        void runOldest() {
            tasks.removeFirst().run();
        }
    }

    private static final class ThreadStartFailure extends Error {
        @Serial
        private static final long serialVersionUID = 1L;

        ThreadStartFailure() {
            super("No thread could start");
        }
    }

    private static final class UnreliableTasks implements Executor {
        private final Executor tasks;
        private boolean rejectNext;

        UnreliableTasks(Executor tasks) {
            this.tasks = tasks;
        }

        @Override
        public void execute(Runnable task) {
            if (rejectNext) {
                rejectNext = false;
                throw new ThreadStartFailure();
            }
            tasks.execute(task);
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
