package com.revue.identity.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.revue.TestcontainersConfiguration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;

@SpringBootTest(properties = "revue.content.publish=false")
@Import(TestcontainersConfiguration.class)
class AccountMigrationTests {
    @Autowired
    DataSource dataSource;

    @Autowired
    JdbcTemplate jdbc;

    @Test
    void upgradesExistingCatalogAndSessionDataWithoutChangingThem() {
        String schema = "upgrade_" + UUID.randomUUID().toString().replace("-", "");
        Flyway.configure().dataSource(dataSource).schemas(schema).defaultSchema(schema).target("3").load().migrate();
        jdbc.update(
            "insert into " + schema + ".sets (id, set_key, title, description, publisher_name, subject, "
                + "created_at, updated_at) " + "values (1, 'existing', 'Existing set', 'Description', 'Author', "
                + "'Japanese', now(), now())");
        jdbc.update(
            "insert into " + schema + ".cards (set_id, content_key, position, question, answer, "
                + "key_ideas, content_version, created_at, updated_at) "
                + "values (1, 'existing-card', 0, 'Question', 'Answer', ARRAY['Key " + "idea'], 3, now(), now())");
        String session = UUID.randomUUID().toString();
        jdbc.update(
            "insert into " + schema + ".spring_session (primary_id, session_id, creation_time, "
                + "last_access_time, max_inactive_interval, expiry_time) " + "values (?, ?, 1, 1, 1800, 1800001)",
            session,
            session);
        var setBefore = jdbc.queryForMap("select * from " + schema + ".sets where id = 1");
        var cardBefore = jdbc.queryForMap(
            "select (row_to_json(c)::jsonb - 'deck_id')::text as card from " + schema
                + ".cards c where content_key = 'existing-card'");
        var sessionBefore = jdbc
            .queryForMap("select * from " + schema + ".spring_session where primary_id = ?", session);

        Flyway.configure().dataSource(dataSource).schemas(schema).defaultSchema(schema).load().migrate();

        assertThat(jdbc.queryForObject("""
            select exists (select 1 from pg_indexes where schemaname = ? and indexname = 'review_logs_card')
            """, Boolean.class, schema)).isTrue();
        assertThat(jdbc.queryForObject("select count(*) from " + schema + ".decks", Integer.class)).isZero();
        assertThat(
            jdbc.queryForObject(
                "select deck_id from " + schema + ".cards where content_key = 'existing-card'",
                Long.class))
            .isNull();
        assertThat(jdbc.queryForObject("select count(*) from " + schema + ".saved_sets", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from " + schema + ".schedules", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from " + schema + ".review_logs", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("select revision from " + schema + ".catalog_publication", Long.class)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from " + schema + ".authentication_attempts", Integer.class))
            .isZero();
        assertThat(jdbc.queryForMap("select account_cap, paused from " + schema + ".signup_settings"))
            .isEqualTo(Map.of("account_cap", 250, "paused", false));
        var setAfter = jdbc.queryForMap("select * from " + schema + ".sets where id = 1");
        assertThat(setAfter.remove("save_allowed")).isEqualTo(false);
        assertThat(setAfter).isEqualTo(setBefore);
        assertThat(
            jdbc.queryForMap(
                "select (row_to_json(c)::jsonb - 'deck_id' - 'deletion_id' - 'origin' - 'copied_card_id'"
                    + " - 'copied_version')::text as card from " + schema
                    + ".cards c where content_key = 'existing-card'"))
            .isEqualTo(cardBefore);
        assertThat(
            jdbc.queryForObject(
                "select deletion_id from " + schema + ".cards where content_key = 'existing-card'",
                UUID.class))
            .isNull();
        assertThat(jdbc.queryForMap("select * from " + schema + ".spring_session where primary_id = ?", session))
            .isEqualTo(sessionBefore);
        assertThat(jdbc.queryForObject("select count(*) from " + schema + ".users", Integer.class)).isZero();
    }

    @Test
    void upgradingV41KeepsLinksThatWereTakenDownOff() {
        String schema = "upgrade_" + UUID.randomUUID().toString().replace("-", "");
        Flyway.configure().dataSource(dataSource).schemas(schema).defaultSchema(schema).target("41").load().migrate();
        UUID owner = UUID.randomUUID();
        jdbc.update(
            "insert into " + schema + ".users(id, username, password_hash, created_at) "
                + "values (?, 'ana', '{test}encoded', now())",
            owner);
        for (String takenDownAt : new String[] {"null", "now()"}) {
            jdbc.update(
                "with deck as (insert into " + schema + ".decks(owner_id, title, created_at, updated_at) "
                    + "values (?, 'Geology', now(), now()) returning id) insert into " + schema
                    + ".deck_links(deck_id, code, turned_on, shows_test, created_at, updated_at, taken_down_at) "
                    + "select id, lpad(id::text, 8, 'a'), true, true, now(), now(), " + takenDownAt + " from deck",
                owner);
        }

        Flyway.configure().dataSource(dataSource).schemas(schema).defaultSchema(schema).load().migrate();

        long takenDown = jdbc.queryForObject(
            "select deck_id from " + schema + ".deck_links where taken_down_at is not null",
            Long.class);
        assertThat(jdbc.queryForList("select deck_id from " + schema + ".open_deck_links", Long.class)).hasSize(1)
            .doesNotContain(takenDown);
        assertThat(jdbc.queryForList("select deck_id from " + schema + ".kept_off_links", Long.class))
            .containsExactly(takenDown);
        assertThat(jdbc.queryForList("select deck_id from " + schema + ".kept_off_decks", Long.class))
            .containsExactly(takenDown);
    }

    @Test
    void upgradingV21KeepsAnExistingDeckDeletionAndItsOriginalDeadline() {
        String schema = "upgrade_" + UUID.randomUUID().toString().replace("-", "");
        Flyway.configure().dataSource(dataSource).schemas(schema).defaultSchema(schema).target("21").load().migrate();
        UUID owner = UUID.randomUUID();
        UUID request = UUID.randomUUID();
        var deadline = OffsetDateTime.parse("2026-12-03T12:01:00Z");
        jdbc.update(
            "insert into " + schema
                + ".users(id, email, password_hash, created_at) values (?, ?, '{test}encoded', now())",
            owner,
            owner + "@example.com");
        long deck = jdbc.queryForObject(
            "insert into " + schema + ".decks(owner_id, title, created_at, updated_at) "
                + "values (?, 'Geology', now(), now()) returning id",
            Long.class,
            owner);
        jdbc.update(
            "insert into " + schema + ".deck_deletions(owner_id, request_id, deck_ids, request_hash, undo_until) "
                + "values (?, ?, array[?::bigint], decode('00', 'hex'), ?)",
            owner,
            request,
            deck,
            deadline);
        jdbc.update("update " + schema + ".decks set deletion_id = ? where id = ?", request, deck);

        Flyway.configure().dataSource(dataSource).schemas(schema).defaultSchema(schema).load().migrate();

        assertThat(
            jdbc.queryForObject(
                "select undo_until from " + schema + ".deck_deletions where owner_id = ? and request_id = ?",
                OffsetDateTime.class,
                owner,
                request))
            .isEqualTo(deadline);
        assertThat(
            jdbc.queryForObject(
                "select deleted_at from " + schema + ".deck_deletions where owner_id = ? and request_id = ?",
                OffsetDateTime.class,
                owner,
                request))
            .isEqualTo(deadline.minusMinutes(1));
        assertThat(jdbc.queryForObject("select deletion_id from " + schema + ".decks where id = ?", UUID.class, deck))
            .isEqualTo(request);
    }

    @Test
    void databaseRejectsPartialDeletionAndInvalidCredentialOrAgreementState() {
        UUID id = UUID.randomUUID();
        jdbc.update(
            "insert into users (id, email, password_hash, created_at) values " + "(?, ?, '{test}encoded', now())",
            id,
            id + "@example.com");
        for (String invalid : new String[] {"deletion_request_id = '00000000-0000-0000-0000-000000000001'",
            "deletion_requested_at = now(), purge_after = now() + interval '7 days'",
            "deletion_request_id = '00000000-0000-0000-0000-000000000001', "
                + "deletion_requested_at = now(), purge_after = now()",
            "credential_version = -1", "privacy_accepted_at = now()", "signup_consent_version = '2026-12-26'",
            "email = 'Upper@Example.com'"}) {
            assertThatThrownBy(() -> jdbc.update("update users set " + invalid + " where id = ?", id))
                .isInstanceOf(DataIntegrityViolationException.class);
        }
    }

    @Test
    void databaseKeepsAnAddressOnlyOnVerificationCodesAndAtMostFiveTries() {
        UUID account = UUID.randomUUID();
        jdbc.update(
            "insert into users (id, username, password_hash, created_at) values (?, ?, '{test}encoded', now())",
            account,
            account.toString().replace("-", ""));
        insertCode(account, "'VERIFY_EMAIL', 'ana@example.com', 5");
        insertCode(account, "'RESET_PASSWORD', null, 0");
        jdbc.update("update auth_challenges set consumed_at = created_at where user_id = ?", account);

        for (String invalid : List.of(
            "'VERIFY_EMAIL', null, 0",
            "'RESET_PASSWORD', 'ana@example.com', 0",
            "'RESET_PASSWORD', null, 6",
            "'RESET_PASSWORD', null, -1")) {
            assertThatThrownBy(() -> insertCode(account, invalid)).as(invalid)
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("auth_challenges_");
        }
    }

    private void insertCode(UUID account, String purposeAddressAndTries) {
        jdbc.update(
            "insert into auth_challenges (id, user_id, token_hash, credential_version, created_at, expires_at, "
                + "purpose, email, failed_attempts) values (gen_random_uuid(), ?, "
                + "encode(sha256(gen_random_uuid()::text::bytea), 'hex'), 0, now(), now() + interval '1 day', "
                + purposeAddressAndTries + ")",
            account);
    }
}
