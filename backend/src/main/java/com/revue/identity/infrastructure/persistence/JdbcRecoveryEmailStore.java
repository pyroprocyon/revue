package com.revue.identity.infrastructure.persistence;

import com.revue.identity.application.AccountProblem;
import com.revue.identity.application.AccountSession;
import com.revue.identity.application.RecoveryEmailStore;
import com.revue.identity.application.VerificationCode;
import com.revue.identity.domain.Account;
import com.revue.identity.domain.CodePurpose;
import com.revue.identity.domain.CodeUsage;
import com.revue.identity.domain.EmailAddress;
import com.revue.shared.infrastructure.AfterCommit;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Keeps each account's codes in {@code auth_challenges} and its confirmed address in {@code users}. */
@Repository
class JdbcRecoveryEmailStore implements RecoveryEmailStore {
    private static final Logger LOG = LoggerFactory.getLogger(JdbcRecoveryEmailStore.class);
    private static final String ACCOUNT = "account";
    private static final String ADDRESS = "address";
    private static final String NOW = "now";
    private static final String NO_ADDRESS = "none";
    private static final String VERIFIED = "verified";

    private final JdbcClient jdbc;

    JdbcRecoveryEmailStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public Addresses addresses(UUID accountId) {
        return jdbc.sql("""
            select account.email, waiting.email as waiting_email
            from users account
            left join auth_challenges waiting on waiting.user_id = account.id and waiting.purpose = 'VERIFY_EMAIL'
                and waiting.consumed_at is null and waiting.credential_version = account.credential_version
            where account.id = :account
            """)
            .param(ACCOUNT, accountId)
            .query((row, _) -> new Addresses(address(row, "email"), address(row, "waiting_email")))
            .single();
    }

    // The sign-in counters use key 1 of this namespace.
    @Override
    public void lockCodeUsage() {
        jdbc.sql("select pg_advisory_xact_lock(1919252085, 2)").query().singleRow();
    }

    @Override
    public CodeUsage codeUsage(UUID accountId, EmailAddress address, Instant startOfDay) {
        return jdbc.sql("""
            select count(*) filter (where today) as all_codes,
                count(*) filter (where today and verification) as verification,
                count(*) filter (where today and verification and user_id = :account) as for_account,
                count(*) filter (where today and email = :address) as to_address,
                max(created_at) filter (where email = :address) as newest_to_address
            from (
                select user_id, email, created_at, created_at >= :startOfDay as today,
                    purpose = 'VERIFY_EMAIL' as verification
                from auth_challenges
            ) codes
            """)
            .param(ACCOUNT, accountId)
            .param(ADDRESS, address.value())
            .param("startOfDay", databaseTime(startOfDay))
            .query((row, _) -> toCodeUsage(row))
            .single();
    }

    @Override
    public void saveVerificationCode(
        VerificationCode code,
        String hash,
        long credentialVersion,
        Instant now,
        Instant expiry) {
        jdbc.sql("""
            insert into auth_challenges
                (id, user_id, purpose, email, token_hash, credential_version, created_at, expires_at)
            values (:id, :account, 'VERIFY_EMAIL', :address, :hash, :version, :now, :expiry)
            """)
            .param("id", code.challengeId())
            .param(ACCOUNT, code.accountId())
            .param(ADDRESS, code.address().value())
            .param("hash", hash)
            .param("version", credentialVersion)
            .param(NOW, databaseTime(now))
            .param("expiry", databaseTime(expiry))
            .update();
    }

    @Override
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public Optional<CountedTry> countTry(AccountSession.Identity identity, Instant now) {
        return jdbc.sql("""
            update auth_challenges set failed_attempts = failed_attempts + 1
            where user_id = :account and purpose = 'VERIFY_EMAIL' and consumed_at is null
                and credential_version = :version and expires_at > :now and failed_attempts < 5
            returning id, token_hash, email, failed_attempts = 5 as last_try
            """)
            .param(ACCOUNT, identity.accountId())
            .param("version", identity.credentialVersion())
            .param(NOW, databaseTime(now))
            .query(
                (row, _) -> new CountedTry(
                    row.getObject("id", UUID.class),
                    row.getString("token_hash"),
                    new EmailAddress(row.getString("email")),
                    row.getBoolean("last_try")))
            .optional();
    }

    // Two servers overlap during a deploy, and the one that uses a code can have the slower clock.
    @Override
    public boolean useCode(UUID challengeId, Instant now) {
        return jdbc.sql("""
            update auth_challenges set consumed_at = greatest(created_at, :now)
            where id = :id and consumed_at is null
            """).param("id", challengeId).param(NOW, databaseTime(now)).update() == 1;
    }

    @Override
    public void endCodes(UUID accountId, CodePurpose purpose, Instant now) {
        jdbc.sql("""
            update auth_challenges set consumed_at = greatest(created_at, :now)
            where user_id = :account and purpose = :purpose and consumed_at is null
            """).param(ACCOUNT, accountId).param("purpose", purpose.name()).param(NOW, databaseTime(now)).update();
    }

    @Override
    public void saveAddress(Account account, EmailAddress address, Instant now) {
        try {
            jdbc.sql("update users set email = :address, email_verified_at = :now where id = :account")
                .param(ADDRESS, address.value())
                .param(NOW, databaseTime(now))
                .param(ACCOUNT, account.id())
                .update();
        } catch (DuplicateKeyException _) {
            throw new AccountProblem(
                AccountProblem.Kind.EMAIL_IN_USE,
                "That email already belongs to another Revue account.");
        }
        logChange(account, VERIFIED);
    }

    @Override
    public void removeAddress(Account account) {
        jdbc.sql("update users set email = null, email_verified_at = null where id = :account")
            .param(ACCOUNT, account.id())
            .update();
        logChange(account, NO_ADDRESS);
    }

    private static void logChange(Account before, String after) {
        AfterCommit.log(
            () -> LOG.atInfo()
                .addKeyValue("event.name", "account.email_changed")
                .addKeyValue("event.outcome", "success")
                .addKeyValue("entity.type", "account_email")
                .addKeyValue("entity.id", before.id().toString())
                .addKeyValue("state.from", before.email() == null ? NO_ADDRESS : VERIFIED)
                .addKeyValue("state.to", after)
                .log("Recovery email change committed"));
    }

    private static CodeUsage toCodeUsage(ResultSet row) throws SQLException {
        var newest = row.getObject("newest_to_address", OffsetDateTime.class);
        return new CodeUsage(
            row.getInt("all_codes"),
            row.getInt("verification"),
            row.getInt("for_account"),
            row.getInt("to_address"),
            newest == null ? null : newest.toInstant());
    }

    private static @Nullable EmailAddress address(ResultSet row, String column) throws SQLException {
        String value = row.getString(column);
        return value == null ? null : new EmailAddress(value);
    }

    private static OffsetDateTime databaseTime(Instant instant) {
        return instant.atOffset(ZoneOffset.UTC);
    }
}
