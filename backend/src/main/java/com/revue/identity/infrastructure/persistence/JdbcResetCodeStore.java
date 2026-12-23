package com.revue.identity.infrastructure.persistence;

import com.revue.identity.application.ResetCode;
import com.revue.identity.application.ResetCodeStore;
import com.revue.identity.domain.AccountName;
import com.revue.identity.domain.EmailAddress;
import com.revue.identity.domain.PasswordHash;
import com.revue.identity.domain.ResetCodeUsage;
import com.revue.identity.domain.Username;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Repository
class JdbcResetCodeStore implements ResetCodeStore {
    private static final String USERNAME = "username";
    private static final String EMAIL = "email";
    private static final String NOW = "now";

    private final JdbcClient jdbc;

    JdbcResetCodeStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public Found find(AccountName name, Instant startOfDay, Instant now) {
        return withName(name, jdbc.sql("""
            select account.id, account.credential_version, account.username, account.email,
                (select count(*) from auth_challenges where created_at >= :startOfDay) as all_codes,
                (select count(*) from auth_challenges code where code.user_id = account.id
                    and code.purpose = 'RESET_PASSWORD' and code.created_at >= :startOfDay) as for_account,
                (select max(code.created_at) from auth_challenges code where code.user_id = account.id
                    and code.purpose = 'RESET_PASSWORD') as newest_for_account
            from (select 1) always_one_row
            left join users account on (account.username = :username or account.email = :email)
                and account.username is not null and account.email_verified_at is not null
                and account.suspended_at is null and (account.purge_after is null or account.purge_after > :now)
            """)).param("startOfDay", databaseTime(startOfDay))
            .param(NOW, databaseTime(now))
            .query((row, _) -> found(row))
            .single();
    }

    @Override
    public void save(ResetCode code, String hash, long credentialVersion, Instant now, Instant expiry) {
        jdbc.sql("""
            insert into auth_challenges (id, user_id, purpose, token_hash, credential_version, created_at, expires_at)
            values (:id, :account, 'RESET_PASSWORD', :hash, :version, :now, :expiry)
            """)
            .param("id", code.challengeId())
            .param("account", code.accountId())
            .param("hash", hash)
            .param("version", credentialVersion)
            .param(NOW, databaseTime(now))
            .param("expiry", databaseTime(expiry))
            .update();
    }

    @Override
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public Optional<CountedTry> countTry(AccountName name, Instant now) {
        return withName(name, jdbc.sql("""
            update auth_challenges code set failed_attempts = failed_attempts + 1
            from users account
            where account.id = code.user_id and (account.username = :username or account.email = :email)
                and code.purpose = 'RESET_PASSWORD' and code.consumed_at is null
                and code.credential_version = account.credential_version
                and code.expires_at > :now and code.failed_attempts < 5
            returning code.id as challenge_id, code.token_hash, account.id, account.credential_version,
                account.username, account.password_hash
            """)).param(NOW, databaseTime(now)).query((row, _) -> countedTry(row)).optional();
    }

    private static JdbcClient.StatementSpec withName(AccountName name, JdbcClient.StatementSpec statement) {
        return statement.param(USERNAME, name.username() == null ? null : name.username().value(), Types.VARCHAR)
            .param(EMAIL, name.email() == null ? null : name.email().value(), Types.VARCHAR);
    }

    private static Found found(ResultSet row) throws SQLException {
        var newest = row.getObject("newest_for_account", OffsetDateTime.class);
        var usage = new ResetCodeUsage(
            row.getInt("all_codes"),
            row.getInt("for_account"),
            newest == null ? null : newest.toInstant());
        var accountId = row.getObject("id", UUID.class);
        return new Found(usage, accountId == null ? null : recipient(accountId, row));
    }

    private static Recipient recipient(UUID accountId, ResultSet row) throws SQLException {
        return new Recipient(
            accountId,
            row.getLong("credential_version"),
            new Username(row.getString(USERNAME)),
            new EmailAddress(row.getString(EMAIL)));
    }

    private static CountedTry countedTry(ResultSet row) throws SQLException {
        return new CountedTry(
            row.getObject("challenge_id", UUID.class),
            row.getString("token_hash"),
            row.getObject("id", UUID.class),
            row.getLong("credential_version"),
            new Username(row.getString(USERNAME)),
            new PasswordHash(row.getString("password_hash")));
    }

    private static OffsetDateTime databaseTime(Instant instant) {
        return instant.atOffset(ZoneOffset.UTC);
    }
}
