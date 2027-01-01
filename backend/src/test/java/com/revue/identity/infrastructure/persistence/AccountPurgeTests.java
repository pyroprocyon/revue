package com.revue.identity.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;

@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest
@Import(TestcontainersConfiguration.class)
class AccountPurgeTests {
    private static final int MORE_THAN_ONE_BATCH = 101;
    private static final String RAISED_EXCEPTION = "P0001";
    private static final String BY_USER = "user_id = ?";
    private static final String BY_OWNER = "owner_id = ?";
    private static final String BY_DECK = "deck_id in (select id from decks where owner_id = ?)";

    /** How to find one learner's rows in every table that names the learner. A new table must be added here. */
    private static final Map<String, String> LEARNER_ROWS = Map.ofEntries(
        Map.entry("users", "id = ?"),
        Map.entry("account_deletions", BY_USER),
        Map.entry("ace_milestones", BY_USER),
        Map.entry("auth_challenges", BY_USER),
        Map.entry("card_deletions", BY_DECK),
        Map.entry("cards", BY_DECK),
        Map.entry("deck_checks", BY_DECK),
        Map.entry("deck_creation_requests", BY_OWNER),
        Map.entry("deck_deletions", BY_OWNER),
        Map.entry("deck_import_requests", BY_OWNER),
        Map.entry("deck_links", BY_DECK),
        Map.entry("deck_reports", "reporter_id = ?"),
        Map.entry("decks", BY_OWNER),
        Map.entry("exam_date_collections", BY_USER),
        Map.entry("exam_dates", BY_USER),
        Map.entry("exam_forecasts", BY_USER),
        Map.entry("kept_card_counts", BY_USER),
        Map.entry("kept_off_decks", BY_OWNER),
        Map.entry("kept_off_links", BY_DECK),
        Map.entry("kept_study_days", BY_USER),
        Map.entry("practice_reveals", BY_USER),
        Map.entry("review_logs", BY_USER),
        Map.entry("saved_sets", BY_USER),
        Map.entry("schedules", BY_USER),
        Map.entry("signup_invites", "redeemed_by_user_id = ?"),
        Map.entry("study_settings", BY_USER));

    @Autowired
    private AccountPurgeJob job;
    @Autowired
    private JdbcAccountPurgeStore store;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private PlatformTransactionManager transactions;

    private long sharedSet;
    private long sharedCard;

    @BeforeEach
    void addSharedReviewer() {
        jdbc.update("update users set deletion_request_id = null, deletion_requested_at = null, purge_after = null");
        jdbc.update("delete from account_deletions");
        String key = UUID.randomUUID().toString();
        sharedSet = insertReturningId("""
            insert into sets(set_key, title, description, publisher_name, subject, created_at, updated_at)
            values (?, 'Shared', 'Description', 'Publisher', 'Biology', now(), now()) returning id
            """, key);
        sharedCard = insertReturningId("""
            insert into cards(set_id, content_key, position, question, answer, created_at, updated_at)
            values (?, ?, 0, 'Question', 'Answer', now(), now()) returning id
            """, sharedSet, key);
    }

    @Test
    void coversEveryTableThatNamesOneLearner() {
        assertThat(jdbc.queryForList("""
            with recursive learner_tables(id) as (
                select 'users'::regclass::oid
                union
                select foreign_key.conrelid from pg_constraint foreign_key
                join learner_tables parent on foreign_key.confrelid = parent.id
                where foreign_key.contype = 'f'
            )
            select relname::text from pg_class where oid in (select id from learner_tables)
            union
            select table_name::text from information_schema.columns
            join information_schema.tables using (table_schema, table_name)
            where table_type = 'BASE TABLE' and table_schema = 'public' and column_name in ('user_id', 'owner_id')
            """, String.class)).containsExactlyInAnyOrderElementsOf(LEARNER_ROWS.keySet());
    }

    @Test
    void erasesEverythingTheLearnerHadAndNothingElse() {
        UUID classmate = learner();
        addRowsInEveryTable(classmate);
        UUID leaving = learner();
        final Map<String, List<String>> before = allRows();
        addRowsInEveryTable(leaving);
        LEARNER_ROWS.keySet()
            .stream()
            .filter(table -> !"account_deletions".equals(table))
            .forEach(table -> assertThat(rowsOf(leaving, table)).as(table).isPositive());
        requestDeletion(leaving, Duration.ofMinutes(-1));

        job.purgeDaily();

        LEARNER_ROWS.keySet()
            .stream()
            .filter(table -> !"account_deletions".equals(table))
            .forEach(table -> assertThat(rowsOf(leaving, table)).as(table).isZero());
        Map<String, List<String>> after = allRows();
        before.get("users").removeIf(row -> row.contains(leaving.toString()));
        Stream.of(before, after)
            .forEach(rows -> rows.get("signup_invites").removeIf(row -> row.contains("\"redeemed_by_user_id\":null")));
        assertThat(after).isEqualTo(before);
        assertThat(jdbc.queryForObject("""
            select count(*) from signup_invites where redeemed_at is not null and redeemed_by_user_id is null
            """, Integer.class)).isPositive();
    }

    @Test
    void recordsThePurgeInTheJournalAndTheLog(CapturedOutput output) {
        UUID leaving = learner();
        UUID request = requestDeletion(leaving, Duration.ofMinutes(-1));
        Instant deadline = jdbc
            .queryForObject("select purge_after from users where id = ?", OffsetDateTime.class, leaving)
            .toInstant();

        job.purgeDaily();

        assertThat(jdbc.queryForObject("""
            select count(*) from account_deletions
            where user_id = ? and request_id = ? and event = 'PURGED' and purge_after = ?
            """, Integer.class, leaving, request, deadline.atOffset(ZoneOffset.UTC))).isOne();
        assertThat(StructuredEvents.named(output, "account.purged")).singleElement().satisfies(event -> {
            assertThat(event.at("/entity/id").asString()).isEqualTo(leaving.toString());
            assertThat(event.at("/deletion/request_id").asString()).isEqualTo(request.toString());
            assertThat(event.at("/deletion/purge_after").asString()).isEqualTo(deadline.toString());
            assertThat(event.at("/operation/id").asString()).isNotBlank();
        });
        JsonNode run = lastRun(output);
        assertThat(run.at("/event/outcome").asString()).isEqualTo("success");
        assertThat(run.at("/purge/purged").asInt()).isOne();
        assertThat(run.at("/purge").has("oldest_overdue")).isFalse();
    }

    @Test
    void failureAtCommitKeepsThatAccountWholeAndTheNextOneIsStillPurged(CapturedOutput output) {
        UUID stuck = learner();
        addRowsInEveryTable(stuck);
        requestDeletion(stuck, Duration.ofDays(-2));
        UUID next = learner();
        requestDeletion(next, Duration.ofDays(-1));
        final Map<String, Integer> before = rowCounts(stuck);
        jdbc.execute("""
            create function refuse_at_commit() returns trigger language plpgsql as $$
            begin raise exception 'synthetic-private-marker'; end $$
            """);
        jdbc.execute(
            "create constraint trigger refuse_at_commit after insert on account_deletions deferrable initially deferred"
                + " for each row when (new.user_id = '" + stuck + "') execute function refuse_at_commit()");
        try {
            job.purgeDaily();
        } finally {
            jdbc.execute("drop function refuse_at_commit() cascade");
        }

        assertThat(rowCounts(stuck)).isEqualTo(before);
        assertThat(rowsOf(next, "users")).isZero();
        assertThat(StructuredEvents.named(output, "account.purged"))
            .extracting(event -> event.at("/entity/id").asString())
            .containsExactly(next.toString());
        assertThat(StructuredEvents.named(output, "account.purge_failed")).singleElement().satisfies(event -> {
            assertThat(event.at("/entity/id").asString()).isEqualTo(stuck.toString());
            assertThat(event.at("/error/cause_type").asString()).isEqualTo("PSQLException");
            assertThat(event.at("/error/code").asString()).isEqualTo(RAISED_EXCEPTION);
        });
        JsonNode run = lastRun(output);
        assertThat(run.at("/event/outcome").asString()).isEqualTo("failure");
        assertThat(run.at("/purge/failed").asInt()).isOne();
        assertThat(run.at("/purge/oldest_overdue").asString()).isNotBlank();
        assertThat(output.getAll()).doesNotContain("synthetic-private-marker");
    }

    @Test
    @Timeout(30)
    void lockedAccountIsLeftForTheNextRunWithoutWaiting(CapturedOutput output) {
        UUID locked = learner();
        requestDeletion(locked, Duration.ofDays(-2));
        UUID next = learner();
        requestDeletion(next, Duration.ofDays(-1));

        new TransactionTemplate(transactions).executeWithoutResult(_ -> {
            jdbc.queryForList("select id from users where id = ? for key share", locked);
            Thread run = Thread.ofPlatform().start(job::purgeAtStartup);
            assertThat(joinedWithin(run, Duration.ofSeconds(15))).isTrue();
            assertThat(rowsOf(next, "users")).isZero();
            assertThat(rowsOf(locked, "users")).isOne();
        });
        assertThat(lastRun(output).at("/purge/skipped").asInt()).isOne();

        job.purgeDaily();
        assertThat(rowsOf(locked, "users")).isZero();
    }

    @Test
    void oneRunGoesPastItsFirstBatch(CapturedOutput output) {
        Stream.generate(this::learner)
            .limit(MORE_THAN_ONE_BATCH)
            .forEach(learner -> requestDeletion(learner, Duration.ofMinutes(-1)));

        job.purgeDaily();

        assertThat(lastRun(output).at("/purge/purged").asInt()).isEqualTo(MORE_THAN_ONE_BATCH);
    }

    @Test
    void twoRunsAtOncePurgeEachAccountOnce() throws Exception {
        List<UUID> leaving = Stream.generate(this::learner).limit(20).toList();
        leaving.forEach(learner -> requestDeletion(learner, Duration.ofMinutes(-1)));
        var together = new CyclicBarrier(2);

        try (var runs = Executors.newFixedThreadPool(2)) {
            for (int run = 0; run < 2; run++) {
                runs.submit(() -> {
                    together.await();
                    job.purgeDaily();
                    return null;
                });
            }
        }

        assertThat(jdbc.queryForList("select user_id from account_deletions where event = 'PURGED'", UUID.class))
            .containsExactlyInAnyOrderElementsOf(leaving);
    }

    @Test
    void keepsAccountsThatAreActiveOrStillInsideTheirWindowAndOldUnverifiedRegistrations() {
        final UUID active = learner();
        UUID waiting = learner();
        requestDeletion(waiting, Duration.ofMinutes(5));
        UUID unverified = UUID.randomUUID();
        jdbc.update("""
            insert into users(id, email, password_hash, created_at)
            values (?, ?, '{test}encoded', now() - interval '30 days')
            """, unverified, unverified + "@example.com");

        job.purgeDaily();

        assertThat(List.of(active, waiting, unverified))
            .allSatisfy(account -> assertThat(rowsOf(account, "users")).isOne());
    }

    @Test
    void cancelThatWinsTheRaceKeepsTheAccount() {
        UUID learner = learner();
        requestDeletion(learner, Duration.ofMinutes(-1));
        var overdue = store.overdue(Instant.now(), null, 1).getFirst();
        jdbc.update("""
            update users set deletion_request_id = null, deletion_requested_at = null, purge_after = null where id = ?
            """, learner);

        assertThat(store.purge(overdue, Instant.now())).isFalse();
        assertThat(rowsOf(learner, "users")).isOne();
    }

    @Test
    void forgetsDeletionsThirtyDaysAfterTheyFinish() {
        final UUID waiting = journal(Map.entry("SCHEDULED", 40));
        final UUID askedAgain = journal(
            Map.entry("SCHEDULED", 60),
            Map.entry("CANCELLED", 55),
            Map.entry("SCHEDULED", 50));
        final UUID recentlyPurged = journal(Map.entry("SCHEDULED", 36), Map.entry("PURGED", 29));
        final UUID longPurged = journal(Map.entry("SCHEDULED", 38), Map.entry("PURGED", 31));
        final UUID longCancelled = journal(Map.entry("SCHEDULED", 38), Map.entry("CANCELLED", 31));

        job.purgeDaily();

        assertThat(rowsOf(waiting, "account_deletions")).isOne();
        assertThat(rowsOf(askedAgain, "account_deletions")).isEqualTo(3);
        assertThat(rowsOf(recentlyPurged, "account_deletions")).isEqualTo(2);
        assertThat(rowsOf(longPurged, "account_deletions")).isZero();
        assertThat(rowsOf(longCancelled, "account_deletions")).isZero();
    }

    private UUID learner() {
        UUID id = UUID.randomUUID();
        jdbc.update("""
            insert into users(id, username, password_hash, created_at, first_study_date, second_study_date)
            values (?, ?, '{test}encoded', now() - interval '60 days', current_date - 2, current_date - 1)
            """, id, id.toString().replace("-", ""));
        return id;
    }

    private UUID requestDeletion(UUID learner, Duration untilDeadline) {
        UUID request = UUID.randomUUID();
        jdbc.update("""
            update users set deletion_request_id = ?, deletion_requested_at = now() - interval '7 days',
                purge_after = now() + make_interval(secs => ?) where id = ?
            """, request, untilDeadline.toSeconds(), learner);
        return request;
    }

    @SafeVarargs
    private UUID journal(Map.Entry<String, Integer>... eventsAndDaysAgo) {
        UUID account = UUID.randomUUID();
        for (var event : eventsAndDaysAgo) {
            jdbc.update("""
                insert into account_deletions(user_id, request_id, event, occurred_at, purge_after)
                values (?, gen_random_uuid(), ?, now() - make_interval(days => ?), now())
                """, account, event.getKey(), event.getValue());
        }
        return account;
    }

    private void addRowsInEveryTable(UUID learner) {
        jdbc.update("insert into study_settings(user_id, daily_new_card_limit) values (?, 20)", learner);
        jdbc.update("insert into saved_sets(user_id, set_id, saved_at) values (?, ?, now())", learner, sharedSet);
        long deck = insertReturningId("""
            insert into decks(owner_id, title, created_at, updated_at) values (?, 'Kept', now(), now()) returning id
            """, learner);
        long card = personalCard(deck);
        study(learner, sharedCard);
        study(learner, card);
        deleteCardWithinUndo(deck, personalCard(deck));
        deleteDeckWithinUndo(learner);
        jdbc.update("""
            insert into deck_creation_requests(owner_id, request_id, created_id) values (?, gen_random_uuid(), ?)
            """, learner, deck);
        jdbc.update("""
            insert into deck_import_requests(owner_id, request_id, deck_id, request_hash, imported_cards)
            values (?, gen_random_uuid(), ?, decode('00', 'hex'), 1)
            """, learner, deck);
        jdbc.update("""
            insert into deck_links(deck_id, code, turned_on, shows_test, created_at, updated_at)
            values (?, substr(md5(gen_random_uuid()::text), 1, 8), true, true, now(), now())
            """, deck);
        addDeckReportAndCheck(learner, deck);
        addExamWithResultAndForecast(learner, deck);
        jdbc.update("insert into ace_milestones(user_id, aces, reached_on) values (?, 1, current_date)", learner);
        jdbc.update("""
            insert into kept_card_counts(user_id, day, started, aces) values (?, current_date, 1, 1)
            """, learner);
        jdbc.update("insert into kept_study_days(user_id, day) values (?, current_date)", learner);
        jdbc.update("""
            insert into signup_invites(id, token_hash, created_at, expires_at, redeemed_at, redeemed_by_user_id)
            values (gen_random_uuid(), encode(sha256(gen_random_uuid()::text::bytea), 'hex'),
                now() - interval '1 day', now() + interval '1 day', now(), ?)
            """, learner);
        jdbc.update("""
            insert into auth_challenges(id, user_id, purpose, token_hash, credential_version, created_at, expires_at)
            values (gen_random_uuid(), ?, 'RESET_PASSWORD', encode(sha256(gen_random_uuid()::text::bytea), 'hex'), 0,
                now(), now() + interval '1 day')
            """, learner);
    }

    private long personalCard(long deck) {
        return insertReturningId("""
            insert into cards(deck_id, position, question, answer, origin, created_at, updated_at)
            values (?, 0, 'Private question', 'Private answer', 'TYPED', now(), now()) returning id
            """, deck);
    }

    private void study(UUID learner, long card) {
        jdbc.update("""
            insert into schedules(user_id, card_id, scheduler_id, scheduler_state) values (?, ?, 'test', '{}')
            """, learner, card);
        jdbc.update("""
            insert into review_logs(user_id, card_id, request_id, review_contract, rating, attempt_mode,
                expected_schedule_version, reviewed_content_version, reviewed_at, local_review_date, scheduler_id,
                recommended_review_date, next_review_date, schedule_version_after)
            values (?, ?, gen_random_uuid(), 'mvp-1', 'GOOD', 'ANSWERED', 0, 1, now(), current_date, 'test',
                current_date + 1, current_date + 1, 1)
            """, learner, card);
        jdbc.update("""
            insert into practice_reveals(user_id, card_id, practiced_at, content_version, outcome)
            values (?, ?, now(), 1, 'REVEALED')
            """, learner, card);
    }

    private void deleteCardWithinUndo(long deck, long card) {
        UUID request = UUID.randomUUID();
        jdbc.update("""
            insert into card_deletions(deck_id, request_id, card_ids, request_hash, deleted_at, undo_until)
            values (?, ?, array[?::bigint], decode('00', 'hex'), now(), now() + interval '1 day')
            """, deck, request, card);
        jdbc.update("update cards set deletion_id = ?, retired_at = now() where id = ?", request, card);
    }

    private void deleteDeckWithinUndo(UUID learner) {
        long deck = insertReturningId("""
            insert into decks(owner_id, title, created_at, updated_at) values (?, 'Deleted', now(), now()) returning id
            """, learner);
        study(learner, personalCard(deck));
        UUID request = UUID.randomUUID();
        jdbc.update("""
            insert into deck_deletions(owner_id, request_id, deck_ids, request_hash, undo_until)
            values (?, ?, array[?::bigint], decode('00', 'hex'), now() + interval '1 day')
            """, learner, request, deck);
        jdbc.update("update decks set deletion_id = ? where id = ?", request, deck);
    }

    private void addExamWithResultAndForecast(UUID learner, long deck) {
        UUID exam = UUID.randomUUID();
        jdbc.update(
            """
                insert into exam_dates(user_id, id, name, exam_date, exam_type, created_at, updated_at, result_feel, result_at)
                values (?, ?, 'Finals', current_date - 1, 'EXAM', now(), now(), 'WELL', now())
                """,
            learner,
            exam);
        jdbc.update(
            "insert into exam_date_collections(user_id, exam_id, deck_id) values (?, ?, ?)",
            learner,
            exam,
            deck);
        jdbc.update(
            "insert into exam_date_collections(user_id, exam_id, set_id) values (?, ?, ?)",
            learner,
            exam,
            sharedSet);
        jdbc.update("""
            insert into exam_forecasts(user_id, exam_id, recorded_at, exam_date, days_left, covers, covered_cards,
                unstarted_cards, reviewed_cards, scheduler_id)
            values (?, ?, now(), current_date, 0, '{}', 0, 0, 0, 'test')
            """, learner, exam);
    }

    private long insertReturningId(String sql, Object... arguments) {
        return jdbc.queryForObject(sql, Long.class, arguments);
    }

    private int rowsOf(UUID learner, String table) {
        return jdbc.queryForObject(
            "select count(*) from " + table + " where " + LEARNER_ROWS.get(table),
            Integer.class,
            learner);
    }

    private Map<String, Integer> rowCounts(UUID learner) {
        var counts = new TreeMap<String, Integer>();
        LEARNER_ROWS.keySet().forEach(table -> counts.put(table, rowsOf(learner, table)));
        return counts;
    }

    /** The report is about someone else's deck when there is one, because that deck stays. */
    private void addDeckReportAndCheck(UUID learner, long deck) {
        jdbc.update("""
            insert into deck_reports(deck_id, reporter_id, reason, deck_version, created_at)
            values (coalesce((select max(id) from decks where owner_id <> ?), ?), ?, 'FAKE', 'version', now())
            """, learner, deck, learner);
        jdbc.update(
            "insert into deck_checks(secret_hash, deck_id, expires_at) values (?, ?, now())",
            "hash" + deck,
            deck);
        jdbc.update("insert into kept_off_links(deck_id, kept_off_deck_id) values (?, ?)", deck, deck);
        jdbc.update("insert into kept_off_decks(deck_id, owner_id, kept_off_at) values (?, ?, now())", deck, learner);
    }

    private Map<String, List<String>> allRows() {
        var rows = new TreeMap<String, List<String>>();
        LEARNER_ROWS.keySet()
            .stream()
            .filter(table -> !"account_deletions".equals(table))
            .forEach(
                table -> rows.put(
                    table,
                    jdbc.queryForList(
                        "select row_to_json(t)::text as content from " + table + " t order by content",
                        String.class)));
        return rows;
    }

    private static JsonNode lastRun(CapturedOutput output) {
        return StructuredEvents.named(output, "account.purge_run").getLast();
    }

    private static boolean joinedWithin(Thread thread, Duration limit) {
        try {
            return thread.join(limit);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(interrupted);
        }
    }
}
