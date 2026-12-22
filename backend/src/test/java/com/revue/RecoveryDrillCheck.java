package com.revue;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.content.application.ContentLoader;
import com.revue.content.infrastructure.files.PublicContent;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.context.TypeExcludeFilter;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.type.classreading.MetadataReader;
import org.springframework.core.type.classreading.MetadataReaderFactory;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.testcontainers.images.builder.Transferable;
import org.testcontainers.postgresql.PostgreSQLContainer;

/** Opt-in backup/restore drill using synthetic accounts and two disposable databases. */
@SpringBootTest
@Import(TestcontainersConfiguration.class)
class RecoveryDrillCheck {
    private static final String DUMP = "/tmp/recovery.dump";
    private static final String JOURNAL = "/tmp/journal.csv";

    @Autowired
    private TestcontainersConfiguration.TestDatabase database;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private ContentLoader loader;

    @Test
    void restorePreservesCatalogAndQuarantineDisablesRestoredAuthentication() throws Exception {
        loader.load(PublicContent.readAndCheck());
        jdbc.update(
            "INSERT INTO users (id, username, email, email_verified_at, password_hash, created_at) VALUES"
                + " ('00000000-0000-0000-0000-000000000001', 'synthetic-user', 'since-replaced@example.com',"
                + " clock_timestamp(), 'synthetic-not-a-password', clock_timestamp()),"
                + " ('00000000-0000-0000-0000-000000000006', NULL, 'before-usernames@example.com',"
                + " clock_timestamp(), 'synthetic-not-a-password', clock_timestamp())");
        jdbc.update(
            "INSERT INTO spring_session (primary_id, session_id, creation_time, last_access_time,"
                + " max_inactive_interval, expiry_time) VALUES ('00000000-0000-0000-0000-000000000002',"
                + " '00000000-0000-0000-0000-000000000003', 1, 1, 3600, 9999999999999)");
        jdbc.update(
            "INSERT INTO signup_invites (id, token_hash, created_at, expires_at) VALUES"
                + " ('00000000-0000-0000-0000-000000000004', repeat('a', 64), clock_timestamp(), clock_timestamp()"
                + " + interval '1 day')");
        jdbc.update(
            "INSERT INTO auth_challenges (id, user_id, purpose, token_hash, credential_version, created_at,"
                + " expires_at) VALUES ('00000000-0000-0000-0000-000000000005',"
                + " '00000000-0000-0000-0000-000000000001', 'RESET_PASSWORD', repeat('b', 64), 0,"
                + " clock_timestamp(), clock_timestamp() + interval '1 day')");
        byte[] dump = backUp();
        try (var restored = TestcontainersConfiguration.newServer()) {
            restored.start();
            final long start = System.nanoTime();
            restore(dump, restored);
            var recovered = jdbcOf(restored);
            assertThat(recovered.queryForList("SELECT * FROM sets ORDER BY id"))
                .isEqualTo(jdbc.queryForList("SELECT * FROM sets ORDER BY id"));
            assertThat(
                recovered.queryForObject(
                    "SELECT md5(string_agg(row_to_json(c)::text, ',' ORDER BY id)) FROM cards c",
                    String.class))
                .isEqualTo(
                    jdbc.queryForObject(
                        "SELECT md5(string_agg(row_to_json(c)::text, ',' ORDER BY id)) FROM cards c",
                        String.class));
            runScript(recovered, "quarantine-restored-database.sql");
            assertThat(recovered.queryForObject("SELECT count(*) FROM spring_session", Integer.class)).isZero();
            assertThat(recovered.queryForObject("SELECT count(*) FROM auth_challenges", Integer.class)).isZero();
            assertThat(
                recovered.queryForList(
                    "SELECT email FROM users WHERE email IS NOT NULL OR email_verified_at IS NOT NULL",
                    String.class))
                .as("only an account without a username keeps its address")
                .containsExactly("before-usernames@example.com");
            assertThat(
                recovered.queryForObject("SELECT count(*) FROM signup_invites WHERE revoked_at IS NULL", Integer.class))
                .isZero();
            assertThat(
                recovered.queryForObject(
                    "SELECT count(*) FROM users WHERE NOT credential_reset_required OR" + " credential_version = 0",
                    Integer.class))
                .isZero();
            Path report = Path.of("target/quality/recovery-drill.json");
            Files.createDirectories(report.getParent());
            Files.writeString(
                report,
                "{\"scope\":\"disposable local restore and authentication"
                    + " quarantine\",\"verified\":true,\"dumpBytes\":" + dump.length + ",\"restoreAndVerifyMs\":"
                    + (System.nanoTime() - start) / 1_000_000 + "}\n");
        }
    }

    @Test
    void restoreFollowsDeletionsThatChangedAfterTheBackup() throws Exception {
        UUID cancelledLater = learner("cancelled_later", "9 days");
        schedule(cancelledLater, "6 days 23 hours");
        final UUID requestedLater = learner("requested_later", "2 days");
        UUID requestedTwice = learner("requested_twice", "9 days");
        schedule(requestedTwice, "6 days");
        UUID purgedLater = learner("purged_later", "9 days");
        addDeckWithinUndo(purgedLater);
        final UUID purgedRequest = schedule(purgedLater, "7 days 1 minute");
        final UUID activeInBackup = learner("active_in_backup", "20 days");
        final UUID untouched = learner("untouched", "20 days");
        final byte[] dump = backUp();

        cancel(cancelledLater);
        schedule(requestedLater, "1 day");
        cancel(requestedTwice);
        final UUID secondRequest = schedule(requestedTwice, "1 hour");
        purge(purgedLater, purgedRequest);
        UUID requestMissingFromJournal = UUID.randomUUID();
        purge(activeInBackup, requestMissingFromJournal);
        UUID createdAndPurgedLater = learner("created_later", "8 days");
        purge(createdAndPurgedLater, schedule(createdAndPurgedLater, "7 days 1 minute"));
        final byte[] journal = copyJournal();

        try (var restored = TestcontainersConfiguration.newServer()) {
            restored.start();
            restore(dump, restored);
            var recovered = jdbcOf(restored);
            makeWaitingDeadlinesOverdue(recovered);
            runScript(recovered, "quarantine-restored-database.sql");
            startAndStopTheApp(restored);
            assertThat(accounts(recovered)).as("an app start before the journal is applied erases nobody")
                .contains(cancelledLater, requestedTwice, purgedLater);

            loadJournal(journal, restored);
            runScript(recovered, "apply-account-deletion-journal.sql");

            assertThat(
                recovered.queryForList("SELECT id FROM users WHERE purge_after <= clock_timestamp()", UUID.class))
                .containsExactlyInAnyOrder(purgedLater, activeInBackup);
            assertThat(pendingRequest(recovered, cancelledLater)).isNull();
            assertThat(pendingRequest(recovered, untouched)).isNull();
            assertThat(pendingRequest(recovered, requestedTwice)).isEqualTo(secondRequest);
            assertThat(pendingRequest(recovered, requestedLater)).isNotNull();
            assertThat(recovered.queryForObject("""
                SELECT count(*) FROM users WHERE id IN (?, ?) AND purge_after
                    BETWEEN clock_timestamp() + interval '6 days 23 hours' AND clock_timestamp() + interval '7 days'
                """, Integer.class, requestedTwice, requestedLater)).isEqualTo(2);

            startAndStopTheApp(restored);

            assertThat(accounts(recovered)).contains(cancelledLater, requestedLater, requestedTwice, untouched)
                .doesNotContain(purgedLater, activeInBackup, createdAndPurgedLater);
            assertThat(recovered.queryForObject("SELECT count(*) FROM decks", Integer.class)).isZero();
            assertThat(
                recovered.queryForObject(
                    "SELECT count(*) FROM account_deletions WHERE user_id = ? AND event = 'PURGED'",
                    Integer.class,
                    purgedLater))
                .as("the purge from the journal and the one after the restore")
                .isEqualTo(2);
        }
    }

    @Test
    void journalRebuiltFromTheLogsErasesPurgedAccountsAgain() throws Exception {
        UUID purged = learner("purged_after_backup", "9 days");
        UUID request = schedule(purged, "6 days");
        UUID activeInBackup = learner("not_yet_requested", "9 days");
        final UUID staying = learner("staying", "9 days");
        final byte[] dump = backUp();

        try (var restored = TestcontainersConfiguration.newServer()) {
            restored.start();
            restore(dump, restored);
            var recovered = jdbcOf(restored);
            runScript(recovered, "quarantine-restored-database.sql");
            for (var logged : Map.of(purged, request, activeInBackup, UUID.randomUUID()).entrySet()) {
                recovered.update("""
                    INSERT INTO account_deletions (user_id, request_id, event, occurred_at, purge_after)
                    VALUES (?, ?, 'PURGED', clock_timestamp(), clock_timestamp() - interval '1 minute')
                    """, logged.getKey(), logged.getValue());
            }
            runScript(recovered, "apply-account-deletion-journal.sql");

            startAndStopTheApp(restored);

            assertThat(accounts(recovered)).contains(staying).doesNotContain(purged, activeInBackup);
        }
    }

    private UUID learner(String username, String age) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
            INSERT INTO users (id, username, password_hash, created_at)
            VALUES (?, ?, 'synthetic-not-a-password', clock_timestamp() - ?::interval)
            """, id, username, age);
        return id;
    }

    private UUID schedule(UUID learner, String requestedAgo) {
        UUID request = UUID.randomUUID();
        jdbc.update("""
            WITH pending AS (
                UPDATE users SET deletion_request_id = ?, deletion_requested_at = now() - ?::interval,
                    purge_after = now() - ?::interval + interval '7 days' WHERE id = ? RETURNING *
            )
            INSERT INTO account_deletions (user_id, request_id, event, occurred_at, purge_after)
            SELECT id, deletion_request_id, 'SCHEDULED', deletion_requested_at, purge_after FROM pending
            """, request, requestedAgo, requestedAgo, learner);
        return request;
    }

    private void cancel(UUID learner) {
        jdbc.update("""
            INSERT INTO account_deletions (user_id, request_id, event, occurred_at, purge_after)
            SELECT id, deletion_request_id, 'CANCELLED', now(), purge_after FROM users WHERE id = ?
            """, learner);
        jdbc.update(
            "UPDATE users SET deletion_request_id = NULL, deletion_requested_at = NULL, purge_after = NULL"
                + " WHERE id = ?",
            learner);
    }

    private void purge(UUID learner, UUID request) {
        jdbc.update("DELETE FROM decks WHERE owner_id = ?", learner);
        jdbc.update("DELETE FROM users WHERE id = ?", learner);
        jdbc.update("""
            INSERT INTO account_deletions (user_id, request_id, event, occurred_at, purge_after)
            VALUES (?, ?, 'PURGED', now(), now() - interval '1 minute')
            """, learner, request);
    }

    private void addDeckWithinUndo(UUID learner) {
        UUID request = UUID.randomUUID();
        Long deck = jdbc.queryForObject("""
            INSERT INTO decks (owner_id, title, created_at, updated_at) VALUES (?, 'Deleted', now(), now()) RETURNING id
            """, Long.class, learner);
        jdbc.update("""
            INSERT INTO deck_deletions (owner_id, request_id, deck_ids, request_hash, undo_until)
            VALUES (?, ?, ARRAY[?::bigint], decode('00', 'hex'), now() + interval '1 day')
            """, learner, request, deck);
        jdbc.update("UPDATE decks SET deletion_id = ? WHERE id = ?", request, deck);
    }

    private static void makeWaitingDeadlinesOverdue(JdbcTemplate recovered) {
        recovered.update("""
            UPDATE users SET deletion_requested_at = created_at, purge_after = now() - interval '1 minute'
            WHERE purge_after IS NOT NULL
            """);
    }

    private static List<UUID> accounts(JdbcTemplate database) {
        return database.queryForList("SELECT id FROM users", UUID.class);
    }

    private static UUID pendingRequest(JdbcTemplate database, UUID learner) {
        return database.queryForObject("SELECT deletion_request_id FROM users WHERE id = ?", UUID.class, learner);
    }

    private byte[] backUp() throws Exception {
        var postgres = database.server();
        run(
            postgres,
            "pg_dump",
            "-U",
            postgres.getUsername(),
            "-d",
            database.name(),
            "-Fc",
            "--no-owner",
            "--no-acl",
            "-f",
            DUMP);
        return postgres.copyFileFromContainer(DUMP, InputStream::readAllBytes);
    }

    private static void restore(byte[] dump, PostgreSQLContainer restored) throws Exception {
        restored.copyFileToContainer(Transferable.of(dump), DUMP);
        run(
            restored,
            "pg_restore",
            "-U",
            restored.getUsername(),
            "-d",
            restored.getDatabaseName(),
            "--no-owner",
            "--no-acl",
            "--exit-on-error",
            DUMP);
    }

    private byte[] copyJournal() throws Exception {
        var postgres = database.server();
        psql(postgres, database.name(), "\\copy account_deletions to '" + JOURNAL + "' csv header");
        return postgres.copyFileFromContainer(JOURNAL, InputStream::readAllBytes);
    }

    private static void loadJournal(byte[] journal, PostgreSQLContainer restored) throws Exception {
        restored.copyFileToContainer(Transferable.of(journal), JOURNAL);
        psql(
            restored,
            restored.getDatabaseName(),
            "delete from account_deletions",
            "\\copy account_deletions from '" + JOURNAL + "' csv header");
    }

    private static void psql(PostgreSQLContainer server, String databaseName, String... commands) throws Exception {
        var arguments = new ArrayList<>(
            List.of("psql", "-U", server.getUsername(), "-d", databaseName, "-v", "ON_ERROR_STOP=1", "-1"));
        for (String command : commands) {
            arguments.add("-c");
            arguments.add(command);
        }
        run(server, arguments.toArray(String[]::new));
    }

    private static void run(PostgreSQLContainer server, String... command) throws Exception {
        var result = server.execInContainer(command);
        assertThat(result.getExitCode()).as(result.getStderr()).isZero();
    }

    private static JdbcTemplate jdbcOf(PostgreSQLContainer restored) {
        return new JdbcTemplate(
            new DriverManagerDataSource(restored.getJdbcUrl(), restored.getUsername(), restored.getPassword()));
    }

    private static void runScript(JdbcTemplate recovered, String script) {
        recovered.execute((ConnectionCallback<Void>) connection -> {
            ScriptUtils.executeSqlScript(connection, new FileSystemResource("../scripts/" + script));
            return null;
        });
    }

    private static void startAndStopTheApp(PostgreSQLContainer restored) {
        new SpringApplicationBuilder(RevueApplication.class)
            .initializers(
                context -> context.getBeanFactory().registerSingleton("withoutTestClasses", new WithoutTestClasses()))
            .run(
                "--server.port=0",
                "--spring.datasource.url=" + restored.getJdbcUrl(),
                "--spring.datasource.username=" + restored.getUsername(),
                "--spring.datasource.password=" + restored.getPassword())
            .close();
    }

    /** Component scanning in the test JVM would otherwise add every test configuration to the started app. */
    private static final class WithoutTestClasses extends TypeExcludeFilter {
        @Override
        public boolean match(MetadataReader metadata, MetadataReaderFactory factory) throws IOException {
            return metadata.getResource().getURL().getPath().contains("/test-classes/");
        }

        @Override
        public boolean equals(Object other) {
            return other instanceof WithoutTestClasses;
        }

        @Override
        public int hashCode() {
            return WithoutTestClasses.class.hashCode();
        }
    }
}
