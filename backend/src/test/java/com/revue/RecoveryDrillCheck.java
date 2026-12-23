package com.revue;

import static com.revue.identity.AccountFixtures.PASSWORD;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.revue.content.application.ContentLoader;
import com.revue.content.infrastructure.files.PublicContent;
import com.revue.identity.AccountBrowser;
import com.revue.identity.EmailLearner;
import com.revue.identity.EmailTestConfiguration;
import com.revue.identity.EmailTestConfiguration.AdjustableClock;
import com.revue.identity.FakeResend;
import com.revue.identity.LockedOutBrowser;
import com.revue.identity.application.OperatorPasswordReset;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.context.TypeExcludeFilter;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.webmvc.test.autoconfigure.SpringBootMockMvcBuilderCustomizer;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.core.type.classreading.MetadataReader;
import org.springframework.core.type.classreading.MetadataReaderFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.testcontainers.containers.Container.ExecResult;
import org.testcontainers.images.builder.Transferable;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.MountableFile;

/** Opt-in backup/restore drill using synthetic accounts and two disposable databases. */
@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest
@AutoConfigureMockMvc
@Import({TestcontainersConfiguration.class, EmailTestConfiguration.class})
class RecoveryDrillCheck {
    private static final String DUMP = "/tmp/recovery.dump";
    private static final String COPIED_ROWS = "/tmp/copied-rows.csv";
    private static final String QUARANTINE = "quarantine-restored-database.sql";
    private static final String APPLY_JOURNAL = "apply-account-deletion-journal.sql";
    private static final String RESTORE_SIGN_IN_DETAILS = "restore-sign-in-details.sql";
    private static final String SELECT_SIGN_IN_DETAILS = """
        select id, password_hash, credential_reset_required, suspended_at, email, email_verified_at from users""";
    private static final String NEW_PASSWORD = "sampaguita garland";

    @Autowired
    private TestcontainersConfiguration.TestDatabase database;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private ContentLoader loader;
    @Autowired
    private MockMvc mvc;
    @Autowired
    private FakeResend resend;
    @Autowired
    private AdjustableClock clock;
    @Autowired
    private OperatorPasswordReset operatorReset;

    @BeforeEach
    void startWithoutAccounts() {
        jdbc.update("DELETE FROM users");
        jdbc.update("DELETE FROM account_deletions");
    }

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
            runScript(restored, QUARANTINE);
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
            runScript(restored, QUARANTINE);
            startAndStopTheApp(restored);
            assertThat(accounts(recovered)).as("an app start before the journal is applied erases nobody")
                .contains(cancelledLater, requestedTwice, purgedLater);

            loadJournal(journal, restored);
            runScript(restored, APPLY_JOURNAL);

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
            runScript(restored, QUARANTINE);
            for (var logged : Map.of(purged, request, activeInBackup, UUID.randomUUID()).entrySet()) {
                recovered.update("""
                    INSERT INTO account_deletions (user_id, request_id, event, occurred_at, purge_after)
                    VALUES (?, ?, 'PURGED', clock_timestamp(), clock_timestamp() - interval '1 minute')
                    """, logged.getKey(), logged.getValue());
            }
            runScript(restored, APPLY_JOURNAL);

            startAndStopTheApp(restored);

            assertThat(accounts(recovered)).contains(staying).doesNotContain(purged, activeInBackup);
        }
    }

    @Test
    void oldDatabaseKeepsCurrentPasswordsAndAddresses() throws Exception {
        var learners = signUpLearners();
        final byte[] dump = backUp();
        learners.changeAfterTheBackup();
        EmailLearner.signedUp(mvc);

        try (var restored = TestcontainersConfiguration.newServer()) {
            restored.start();
            restore(dump, restored);
            copySignInDetailsFromTheOldDatabase(restored);
            quarantineAndApplyJournal(restored);

            assertThat(restoreSignInDetails(restored)).isEqualTo("""
                rows_copied,rows_without_account,accounts_without_row,open_rows_copied,open_accounts
                13,1,1,11,11
                """);

            var recovered = jdbcOf(restored);
            try (var app = startTheApp(restored)) {
                assertSignsIn(app, learners.unchanged, PASSWORD);
                for (var changed : List
                    .of(learners.changedPassword, learners.addedAddressAndChangedPassword, learners.resetByOperator)) {
                    assertSignsIn(app, changed, NEW_PASSWORD);
                    assertIsRefused(app, changed, PASSWORD);
                }
                assertIsRefused(app, learners.suspended, PASSWORD);
                assertIsRefused(app, learners.closedByAnEarlierRestore, PASSWORD);
                assertDeletionsWork(app, learners, recovered);
                assertOldSessionAndCodeFail(app, learners);
            }
            assertThat(verifiedAddresses(recovered)).isEqualTo(
                Map.of(
                    learners.unchanged.name,
                    learners.unchanged.address("first"),
                    learners.changedPassword.name,
                    learners.changedPassword.address("first"),
                    learners.addedAddressAndChangedPassword.name,
                    learners.addedAddressAndChangedPassword.address("first"),
                    learners.replacedAddress.name,
                    learners.replacedAddress.address("second"),
                    learners.tookAddress.name,
                    learners.gaveAddressAway.address("first")));
        }
    }

    @Test
    void logsAndNotesCloseOnlyTheAccountsThatChanged(CapturedOutput output) throws Exception {
        var learners = signUpLearners();
        final Instant backupStarted = Instant.now();
        final byte[] dump = backUp();
        learners.changeAfterTheBackup();
        final List<UUID> passwordChanges = loggedAfter(backupStarted, "account.password_changed", output);
        final List<UUID> addressChanges = loggedAfter(backupStarted, "account.email_changed", output);

        try (var restored = TestcontainersConfiguration.newServer()) {
            restored.start();
            restore(dump, restored);
            var recovered = jdbcOf(restored);
            copySignInDetailsBeforeQuarantine(recovered);
            passwordChanges.forEach(id -> requireReset(recovered, id));
            requireReset(recovered, idOf(learners.resetByOperator));
            suspend(recovered, idOf(learners.suspended));
            addressChanges.forEach(id -> clearAddress(recovered, id));
            quarantineAndApplyJournal(restored);

            assertThat(restoreSignInDetails(restored)).isEqualTo("""
                rows_copied,rows_without_account,accounts_without_row,open_rows_copied,open_accounts
                14,0,0,9,9
                """);

            try (var app = startTheApp(restored)) {
                for (var open : List.of(
                    learners.unchanged,
                    learners.replacedAddress,
                    learners.removedAddress,
                    learners.gaveAddressAway,
                    learners.tookAddress)) {
                    assertSignsIn(app, open, PASSWORD);
                }
                for (var closed : List.of(
                    learners.changedPassword,
                    learners.addedAddressAndChangedPassword,
                    learners.resetByOperator,
                    learners.suspended,
                    learners.closedByAnEarlierRestore)) {
                    assertIsRefused(app, closed, PASSWORD);
                    assertIsRefused(app, closed, NEW_PASSWORD);
                }
                assertDeletionsWork(app, learners, recovered);
                assertOldSessionAndCodeFail(app, learners);
            }
            assertThat(suspendedAccounts(recovered)).containsExactly(learners.suspended.name);
            assertOnlyUnchangedAddressesAreLeft(recovered, learners);
        }
    }

    @Test
    void withoutTheNotesEveryoneStaysClosed(CapturedOutput output) throws Exception {
        var learners = signUpLearners();
        final Instant backupStarted = Instant.now();
        final byte[] dump = backUp();
        learners.changeAfterTheBackup();
        final List<UUID> addressChanges = loggedAfter(backupStarted, "account.email_changed", output);

        try (var restored = TestcontainersConfiguration.newServer()) {
            restored.start();
            restore(dump, restored);
            var recovered = jdbcOf(restored);
            copySignInDetailsBeforeQuarantine(recovered);
            requireResetForEveryone(recovered);
            addressChanges.forEach(id -> clearAddress(recovered, id));
            quarantineAndApplyJournal(restored);

            assertThat(restoreSignInDetails(restored)).isEqualTo("""
                rows_copied,rows_without_account,accounts_without_row,open_rows_copied,open_accounts
                14,0,0,0,0
                """);

            assertNobodyGetsIn(restored, learners);
            assertOnlyUnchangedAddressesAreLeft(recovered, learners);
        }
    }

    @Test
    void breakInLeavesEveryoneClosedAndOnlyTrustedAddresses() throws Exception {
        var learners = signUpLearners();
        final EmailLearner attackedBeforeTheBackup = signedUpWithAddress();
        final EmailLearner attackedAfterTheBackup = signedUpWithAddress();
        final byte[] addressesBeforeTheBreakIn = copyAddresses();
        setAddressAsAnIntruder(attackedBeforeTheBackup);
        final byte[] dump = backUp();
        learners.changeAfterTheBackup();
        setAddressAsAnIntruder(attackedAfterTheBackup);
        final byte[] addressesInTheOldDatabase = copyAddresses();

        try (var restored = TestcontainersConfiguration.newServer()) {
            restored.start();
            restore(dump, restored);
            var recovered = jdbcOf(restored);
            copySignInDetailsBeforeQuarantine(recovered);
            requireResetForEveryone(recovered);
            suspend(recovered, idOf(learners.suspended));
            keepOnlyAddressesAlsoIn(addressesBeforeTheBreakIn, restored);
            keepOnlyAddressesAlsoIn(addressesInTheOldDatabase, restored);
            quarantineAndApplyJournal(restored);

            assertThat(restoreSignInDetails(restored)).isEqualTo("""
                rows_copied,rows_without_account,accounts_without_row,open_rows_copied,open_accounts
                16,0,0,0,0
                """);

            assertNobodyGetsIn(restored, learners);
            assertThat(suspendedAccounts(recovered)).containsExactly(learners.suspended.name);
            assertOnlyUnchangedAddressesAreLeft(recovered, learners);
        }
    }

    @Test
    void closedAccountGetsBackInThroughItsEmail() throws Exception {
        clock.startNextDayAtTenUtc();
        var withAddress = signedUpWithAddress();
        var withoutAddress = EmailLearner.signedUp(mvc);
        final byte[] dump = backUp();

        try (var restored = TestcontainersConfiguration.newServer()) {
            restored.start();
            restore(dump, restored);
            var recovered = jdbcOf(restored);
            copySignInDetailsBeforeQuarantine(recovered);
            requireResetForEveryone(recovered);
            quarantineAndApplyJournal(restored);
            restoreSignInDetails(restored);

            try (var app = startTheApp(restored)) {
                var guest = new LockedOutBrowser(app.mvc);
                assertThat(guest.askForCode(withoutAddress.name).getStatus()).isEqualTo(202);
                assertThat(guest.askForCode(withAddress.name).getStatus()).isEqualTo(202);
                String code = resend.awaitEmail(withAddress.address("first"), 2).code();
                assertIsRefused(app, withAddress, PASSWORD);

                assertThat(guest.confirm(withAddress.name, code, NEW_PASSWORD).getStatus()).isEqualTo(204);

                assertSignsIn(app, withAddress, NEW_PASSWORD);
                assertIsRefused(app, withAddress, PASSWORD);
                assertIsRefused(app, withoutAddress, PASSWORD);
                assertThat(
                    recovered.queryForObject(
                        "SELECT count(*) FROM auth_challenges WHERE purpose = 'RESET_PASSWORD'",
                        Integer.class))
                    .as("codes made for the two requests")
                    .isEqualTo(1);
            }
        }
    }

    @Test
    void passwordResetThatOnlyTheLogsShowKeepsItsAccountClosed(CapturedOutput output) throws Exception {
        clock.startNextDayAtTenUtc();
        final var unchanged = signedUpWithAddress();
        var reset = signedUpWithAddress();
        final Instant backupStarted = Instant.now();
        final byte[] dump = backUp();
        var guest = new LockedOutBrowser(mvc);
        guest.askForCode(reset.name);
        String code = resend.awaitEmail(reset.address("first"), 2).code();
        assertThat(guest.confirm(reset.name, code, NEW_PASSWORD).getStatus()).isEqualTo(204);
        final List<UUID> passwordChanges = loggedAfter(backupStarted, "account.password_changed", output);

        try (var restored = TestcontainersConfiguration.newServer()) {
            restored.start();
            restore(dump, restored);
            var recovered = jdbcOf(restored);
            copySignInDetailsBeforeQuarantine(recovered);
            passwordChanges.forEach(id -> requireReset(recovered, id));
            quarantineAndApplyJournal(restored);
            restoreSignInDetails(restored);

            try (var app = startTheApp(restored)) {
                assertSignsIn(app, unchanged, PASSWORD);
                assertIsRefused(app, reset, PASSWORD);
                assertIsRefused(app, reset, NEW_PASSWORD);
            }
        }
    }

    @Test
    void missingOrEmptySignInDetailsChangeNothing() throws Exception {
        learner("in_backup", "9 days");
        final byte[] dump = backUp();

        try (var restored = TestcontainersConfiguration.newServer()) {
            restored.start();
            restore(dump, restored);
            var recovered = jdbcOf(restored);
            runScript(restored, QUARANTINE);
            final var quarantined = recovered.queryForList("SELECT * FROM users");

            var withoutTable = execScript(restored, RESTORE_SIGN_IN_DETAILS);
            recovered.execute("CREATE TABLE restored_sign_in_details AS " + SELECT_SIGN_IN_DETAILS + " WITH NO DATA");
            var withEmptyTable = execScript(restored, RESTORE_SIGN_IN_DETAILS);

            assertThat(withoutTable.getExitCode()).isNotZero();
            assertThat(withoutTable.getStderr()).contains("restored_sign_in_details", "does not exist");
            assertThat(withEmptyTable.getExitCode()).isNotZero();
            assertThat(withEmptyTable.getStderr()).contains("restored_sign_in_details is empty");
            assertThat(recovered.queryForList("SELECT * FROM users")).isEqualTo(quarantined);
        }
    }

    @Test
    void withoutQuarantineNoSignInDetailsAreCopied() throws Exception {
        UUID changedPassword = learner("changed_password", "9 days");
        final byte[] dump = backUp();

        try (var restored = TestcontainersConfiguration.newServer()) {
            restored.start();
            restore(dump, restored);
            var recovered = jdbcOf(restored);
            copySignInDetailsBeforeQuarantine(recovered);
            requireReset(recovered, changedPassword);
            final var usersBefore = recovered.queryForList("SELECT * FROM users");

            var withoutQuarantine = execScript(restored, RESTORE_SIGN_IN_DETAILS);

            assertThat(withoutQuarantine.getExitCode()).isNotZero();
            assertThat(withoutQuarantine.getStderr()).contains("run quarantine-restored-database.sql first");
            assertThat(recovered.queryForList("SELECT * FROM users")).isEqualTo(usersBefore);
            assertThat(recovered.queryForObject("SELECT count(*) FROM restored_sign_in_details", Integer.class))
                .as("the details are still there for the next try")
                .isEqualTo(1);
        }
    }

    @Test
    void accountListedTwiceStopsTheScript() throws Exception {
        learner("listed_twice", "9 days");
        final byte[] dump = backUp();

        try (var restored = TestcontainersConfiguration.newServer()) {
            restored.start();
            restore(dump, restored);
            var recovered = jdbcOf(restored);
            copySignInDetailsBeforeQuarantine(recovered);
            recovered.update("INSERT INTO restored_sign_in_details " + SELECT_SIGN_IN_DETAILS);
            runScript(restored, QUARANTINE);
            final var quarantined = recovered.queryForList("SELECT * FROM users");

            var listedTwice = execScript(restored, RESTORE_SIGN_IN_DETAILS);

            assertThat(listedTwice.getExitCode()).isNotZero();
            assertThat(listedTwice.getStderr()).contains("lists an account twice");
            assertThat(recovered.queryForList("SELECT * FROM users")).isEqualTo(quarantined);
        }
    }

    @Test
    void accountMissingFromTheSignInDetailsStaysClosed() throws Exception {
        UUID inTable = learner("in_table", "9 days");
        UUID missing = learner("missing", "9 days");
        UUID beforeUsernames = accountFromBeforeUsernames();
        final byte[] dump = backUp();

        try (var restored = TestcontainersConfiguration.newServer()) {
            restored.start();
            restore(dump, restored);
            var recovered = jdbcOf(restored);
            copySignInDetailsBeforeQuarantine(recovered);
            clearAddress(recovered, beforeUsernames);
            recovered.update("DELETE FROM restored_sign_in_details WHERE id = ?", missing);
            recovered.update("""
                INSERT INTO restored_sign_in_details
                VALUES (gen_random_uuid(), 'synthetic-not-a-password', false, NULL, 'no-account@example.com', now())
                """);
            quarantineAndApplyJournal(restored);

            assertThat(restoreSignInDetails(restored)).isEqualTo("""
                rows_copied,rows_without_account,accounts_without_row,open_rows_copied,open_accounts
                2,1,1,2,2
                """);

            assertThat(recovered.queryForList("SELECT id FROM users WHERE NOT credential_reset_required", UUID.class))
                .containsExactlyInAnyOrder(inTable, beforeUsernames);
            assertThat(accounts(recovered)).hasSize(3);
            assertThat(verifiedAddresses(recovered)).isEmpty();
            assertThat(recovered.queryForObject("SELECT email FROM users WHERE id = ?", String.class, beforeUsernames))
                .as("an account needs a username or an address")
                .isEqualTo("before-usernames@example.com");
            assertThat(
                recovered.queryForObject("SELECT to_regclass('restored_sign_in_details') IS NULL", Boolean.class))
                .as("the table with password hashes is gone")
                .isTrue();
        }
    }

    private Learners signUpLearners() throws Exception {
        clock.startNextDayAtTenUtc();
        return new Learners();
    }

    private EmailLearner signedUpWithAddress() throws Exception {
        var learner = EmailLearner.signedUp(mvc);
        confirmAddress(learner, learner.address("first"), 1);
        return learner;
    }

    private void confirmAddress(EmailLearner learner, String address, int emailsToAddress) throws Exception {
        assertThat(learner.propose(address).getStatus()).isEqualTo(202);
        String code = resend.awaitEmail(address, emailsToAddress).code();
        assertThat(learner.confirm(code).getStatus()).isEqualTo(200);
    }

    private void setAddressAsAnIntruder(EmailLearner learner) {
        jdbc.update("UPDATE users SET email = ? WHERE username = ?", learner.address("intruder"), learner.name);
    }

    private UUID accountFromBeforeUsernames() {
        UUID id = UUID.randomUUID();
        jdbc.update("""
            INSERT INTO users (id, email, email_verified_at, password_hash, created_at)
            VALUES (?, 'before-usernames@example.com', now(), 'synthetic-not-a-password', now())
            """, id);
        return id;
    }

    private UUID idOf(EmailLearner learner) {
        return jdbc.queryForObject("SELECT id FROM users WHERE username = ?", UUID.class, learner.name);
    }

    private static List<UUID> loggedAfter(Instant start, String event, CapturedOutput output) {
        return StructuredEvents.named(output, event)
            .stream()
            .filter(logged -> Instant.parse(logged.get("@timestamp").asString()).isAfter(start))
            .map(logged -> UUID.fromString(logged.at("/entity/id").asString()))
            .toList();
    }

    private void copySignInDetailsFromTheOldDatabase(PostgreSQLContainer restored) throws Exception {
        byte[] details = copyOut("(" + SELECT_SIGN_IN_DETAILS + ")");
        copyIn(
            details,
            restored,
            "create table restored_sign_in_details as " + SELECT_SIGN_IN_DETAILS + " with no data",
            "\\copy restored_sign_in_details from '" + COPIED_ROWS + "' csv header");
    }

    private static void copySignInDetailsBeforeQuarantine(JdbcTemplate recovered) {
        recovered.execute("CREATE TABLE restored_sign_in_details AS " + SELECT_SIGN_IN_DETAILS);
    }

    private static void requireReset(JdbcTemplate recovered, UUID learner) {
        recovered.update("UPDATE restored_sign_in_details SET credential_reset_required = true WHERE id = ?", learner);
    }

    private static void requireResetForEveryone(JdbcTemplate recovered) {
        recovered.update("UPDATE restored_sign_in_details SET credential_reset_required = true");
    }

    private static void suspend(JdbcTemplate recovered, UUID learner) {
        recovered.update("UPDATE restored_sign_in_details SET suspended_at = now() WHERE id = ?", learner);
    }

    private static void clearAddress(JdbcTemplate recovered, UUID learner) {
        recovered
            .update("UPDATE restored_sign_in_details SET email = NULL, email_verified_at = NULL WHERE id = ?", learner);
    }

    private byte[] copyAddresses() throws Exception {
        return copyOut("(select id, email from users where email is not null)");
    }

    private static void keepOnlyAddressesAlsoIn(byte[] addresses, PostgreSQLContainer restored) throws Exception {
        copyIn(
            addresses,
            restored,
            "create temporary table known_addresses (id uuid, email text)",
            "\\copy known_addresses from '" + COPIED_ROWS + "' csv header",
            """
                update restored_sign_in_details details set email = null, email_verified_at = null
                where not exists (
                    select from known_addresses known where known.id = details.id and known.email = details.email)
                """);
    }

    private void quarantineAndApplyJournal(PostgreSQLContainer restored) throws Exception {
        runScript(restored, QUARANTINE);
        loadJournal(copyJournal(), restored);
        runScript(restored, APPLY_JOURNAL);
    }

    private static String restoreSignInDetails(PostgreSQLContainer restored) throws Exception {
        return runScript(restored, RESTORE_SIGN_IN_DETAILS);
    }

    private static void assertSignsIn(RestoredApp app, EmailLearner learner, String password) throws Exception {
        assertThat(app.signInStatus(learner, password)).isEqualTo(200);
    }

    private static void assertIsRefused(RestoredApp app, EmailLearner learner, String password) throws Exception {
        assertThat(app.signInStatus(learner, password)).isEqualTo(401);
    }

    private static void assertDeletionsWork(RestoredApp app, Learners learners, JdbcTemplate recovered)
        throws Exception {
        assertThat(app.signInStatus(learners.waitingForDeletion, PASSWORD)).as("can still cancel").isEqualTo(409);
        assertSignsIn(app, learners.cancelledDeletion, PASSWORD);
        assertThat(usernames(recovered)).doesNotContain(learners.purged.name);
    }

    private static void assertOldSessionAndCodeFail(RestoredApp app, Learners learners) throws Exception {
        assertThat(app.statusWithOldSession(learners.unchanged)).isEqualTo(401);
        var answer = EmailLearner.signedIn(app.mvc, learners.unchanged.name).confirm(learners.openCode);
        assertThat(answer.getStatus()).isEqualTo(400);
        assertThat(EmailLearner.json(answer).get("type").asString()).isEqualTo("/problems/code-ended");
    }

    private void assertNobodyGetsIn(PostgreSQLContainer restored, Learners learners) throws Exception {
        var recovered = jdbcOf(restored);
        try (var app = startTheApp(restored)) {
            for (var username : usernames(recovered)) {
                assertThat(app.signInStatus(username, PASSWORD)).isEqualTo(401);
                assertThat(app.signInStatus(username, NEW_PASSWORD)).isEqualTo(401);
            }
            assertThat(app.statusWithOldSession(learners.unchanged)).isEqualTo(401);
            assertThat(recovered.queryForObject("SELECT count(*) FROM auth_challenges", Integer.class)).isZero();
            assertThat(pendingRequest(recovered, idOf(learners.waitingForDeletion))).isNotNull();
            assertThat(pendingRequest(recovered, idOf(learners.cancelledDeletion))).isNull();
            assertThat(usernames(recovered)).contains(learners.waitingForDeletion.name)
                .doesNotContain(learners.purged.name);
        }
    }

    private static void assertOnlyUnchangedAddressesAreLeft(JdbcTemplate recovered, Learners learners) {
        assertThat(verifiedAddresses(recovered)).isEqualTo(
            Map.of(
                learners.unchanged.name,
                learners.unchanged.address("first"),
                learners.changedPassword.name,
                learners.changedPassword.address("first")));
    }

    private static Map<String, String> verifiedAddresses(JdbcTemplate database) {
        var addresses = new HashMap<String, String>();
        database.query(
            "SELECT username, email FROM users WHERE username IS NOT NULL AND email IS NOT NULL"
                + " AND email_verified_at IS NOT NULL",
            row -> {
                addresses.put(row.getString("username"), row.getString("email"));
            });
        return addresses;
    }

    private static List<String> usernames(JdbcTemplate database) {
        return database.queryForList("SELECT username FROM users WHERE username IS NOT NULL", String.class);
    }

    private static List<String> suspendedAccounts(JdbcTemplate database) {
        return database.queryForList("SELECT username FROM users WHERE suspended_at IS NOT NULL", String.class);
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
        return copyOut("account_deletions");
    }

    private static void loadJournal(byte[] journal, PostgreSQLContainer restored) throws Exception {
        copyIn(
            journal,
            restored,
            "delete from account_deletions",
            "\\copy account_deletions from '" + COPIED_ROWS + "' csv header");
    }

    private byte[] copyOut(String tableOrQuery) throws Exception {
        var postgres = database.server();
        psql(postgres, database.name(), "\\copy " + tableOrQuery + " to '" + COPIED_ROWS + "' csv header");
        return postgres.copyFileFromContainer(COPIED_ROWS, InputStream::readAllBytes);
    }

    private static void copyIn(byte[] rows, PostgreSQLContainer restored, String... commands) throws Exception {
        restored.copyFileToContainer(Transferable.of(rows), COPIED_ROWS);
        psql(restored, restored.getDatabaseName(), commands);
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

    private static String runScript(PostgreSQLContainer restored, String script) throws Exception {
        var result = execScript(restored, script);
        assertThat(result.getExitCode()).as(result.getStderr()).isZero();
        return result.getStdout();
    }

    private static ExecResult execScript(PostgreSQLContainer restored, String script) throws Exception {
        String copied = "/tmp/" + script;
        restored.copyFileToContainer(MountableFile.forHostPath("../scripts/" + script), copied);
        return restored.execInContainer(
            "psql",
            "-U",
            restored.getUsername(),
            "-d",
            restored.getDatabaseName(),
            "-v",
            "ON_ERROR_STOP=1",
            "--quiet",
            "--csv",
            "-f",
            copied);
    }

    private void startAndStopTheApp(PostgreSQLContainer restored) {
        startTheApp(restored).close();
    }

    private RestoredApp startTheApp(PostgreSQLContainer restored) {
        var context = new SpringApplicationBuilder(RevueApplication.class)
            .initializers(
                starting -> starting.getBeanFactory().registerSingleton("withoutTestClasses", new WithoutTestClasses()))
            .run(
                "--server.port=0",
                "--spring.datasource.url=" + restored.getJdbcUrl(),
                "--spring.datasource.username=" + restored.getUsername(),
                "--spring.datasource.password=" + restored.getPassword(),
                "--revue.email.api-key=" + FakeResend.API_KEY,
                "--revue.email.api-url=" + resend.address());
        return new RestoredApp(context);
    }

    /** Learners of the old app. After the backup, each one goes through what its name says. */
    private final class Learners {
        private final EmailLearner unchanged = signedUpWithAddress();
        private final EmailLearner changedPassword = signedUpWithAddress();
        private final EmailLearner addedAddressAndChangedPassword = EmailLearner.signedUp(mvc);
        private final EmailLearner replacedAddress = signedUpWithAddress();
        private final EmailLearner removedAddress = signedUpWithAddress();
        private final EmailLearner gaveAddressAway = signedUpWithAddress();
        private final EmailLearner tookAddress = EmailLearner.signedUp(mvc);
        private final EmailLearner resetByOperator = EmailLearner.signedUp(mvc);
        private final EmailLearner suspended = EmailLearner.signedUp(mvc);
        private final EmailLearner closedByAnEarlierRestore = EmailLearner.signedUp(mvc);
        private final EmailLearner waitingForDeletion = EmailLearner.signedUp(mvc);
        private final EmailLearner cancelledDeletion = EmailLearner.signedUp(mvc);
        private final EmailLearner purged = EmailLearner.signedUp(mvc);
        private final String openCode;
        private final UUID purgedRequest;

        Learners() throws Exception {
            accountFromBeforeUsernames();
            // The journal's deadline for the purged account must be later than its creation.
            jdbc.update("UPDATE users SET created_at = created_at - interval '9 days'");
            jdbc.update(
                "UPDATE users SET credential_reset_required = true WHERE username = ?",
                closedByAnEarlierRestore.name);
            schedule(idOf(waitingForDeletion), "1 day");
            schedule(idOf(cancelledDeletion), "1 day");
            purgedRequest = schedule(idOf(purged), "1 day");
            assertThat(unchanged.propose(unchanged.address("second")).getStatus()).isEqualTo(202);
            openCode = resend.awaitEmail(unchanged.address("second"), 1).code();
        }

        void changeAfterTheBackup() throws Exception {
            assertThat(changedPassword.changePassword(NEW_PASSWORD).getStatus()).isEqualTo(204);
            confirmAddress(addedAddressAndChangedPassword, addedAddressAndChangedPassword.address("first"), 1);
            assertThat(addedAddressAndChangedPassword.changePassword(NEW_PASSWORD).getStatus()).isEqualTo(204);
            confirmAddress(replacedAddress, replacedAddress.address("second"), 1);
            assertThat(removedAddress.remove(PASSWORD).getStatus()).isEqualTo(204);
            moveAddress();
            operatorReset.reset(resetByOperator.name, NEW_PASSWORD);
            jdbc.update("UPDATE users SET suspended_at = now() WHERE username = ?", suspended.name);
            cancel(idOf(cancelledDeletion));
            purge(idOf(purged), purgedRequest);
        }

        private void moveAddress() throws Exception {
            assertThat(gaveAddressAway.remove(PASSWORD).getStatus()).isEqualTo(204);
            clock.advance(Duration.ofSeconds(61));
            int firstCodeAndRemovalNoticeAndNewCode = 3;
            confirmAddress(tookAddress, gaveAddressAway.address("first"), firstCodeAndRemovalNoticeAndNewCode);
        }
    }

    private static final class RestoredApp implements AutoCloseable {
        private final ConfigurableApplicationContext context;
        private final MockMvc mvc;

        RestoredApp(ConfigurableApplicationContext context) {
            this.context = context;
            var webContext = (WebApplicationContext) context;
            var builder = MockMvcBuilders.webAppContextSetup(webContext);
            new SpringBootMockMvcBuilderCustomizer(webContext).customize(builder);
            mvc = builder.build();
        }

        int signInStatus(EmailLearner learner, String password) throws Exception {
            return signInStatus(learner.name, password);
        }

        int signInStatus(String username, String password) throws Exception {
            var browser = new AccountBrowser(mvc);
            browser.csrf();
            return browser.send(AccountBrowser.login(username, password)).getResponse().getStatus();
        }

        int statusWithOldSession(EmailLearner learner) throws Exception {
            var browser = new AccountBrowser(mvc);
            browser.cookies.putAll(learner.browser.cookies);
            return browser.send(get("/api/v1/me")).getResponse().getStatus();
        }

        @Override
        public void close() {
            context.close();
        }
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
