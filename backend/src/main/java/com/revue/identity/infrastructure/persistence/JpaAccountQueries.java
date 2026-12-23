package com.revue.identity.infrastructure.persistence;

import com.revue.identity.application.AccountQueries;
import com.revue.identity.domain.Account;
import com.revue.identity.domain.DeletionRequest;
import com.revue.identity.domain.EmailAddress;
import com.revue.identity.domain.Username;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * The learner lock loads the account into the JPA persistence context because the study-day update in the same
 * transaction changes that row. The session check runs on every request, and in profiling its JDBC read used about half
 * the CPU of the same JPQL query.
 */
@Repository
public class JpaAccountQueries implements AccountQueries {
    private final EntityManager entityManager;
    private final JdbcClient jdbc;

    public JpaAccountQueries(EntityManager entityManager, JdbcClient jdbc) {
        this.entityManager = entityManager;
        this.jdbc = jdbc;
    }

    @Override
    public Optional<Credentials> byUsername(Username username) {
        var row = entityManager.createQuery("select a from Account a where a.username = :username", AccountRow.class)
            .setParameter("username", username.value())
            .getSingleResultOrNull();
        return Optional.ofNullable(row).map(AccountRow::toCredentials);
    }

    @Override
    public Optional<Credentials> byVerifiedEmail(EmailAddress email) {
        var row = entityManager.createQuery("""
            select a from Account a
            where a.email = :email and a.emailVerifiedAt is not null and a.username is not null
            """, AccountRow.class).setParameter("email", email.value()).getSingleResultOrNull();
        return Optional.ofNullable(row).map(AccountRow::toCredentials);
    }

    @Override
    public Optional<Username> sessionUsername(UUID id, long credentialVersion) {
        return jdbc.sql("""
            select username, deletion_request_id, suspended_at, credential_reset_required
            from users
            where id = :id and credential_version = :credentialVersion and username is not null
            """)
            .param("id", id)
            .param("credentialVersion", credentialVersion)
            .query((row, _) -> sessionAccount(row))
            .optional()
            .filter(account -> account.access() == Account.Access.ACTIVE)
            .map(account -> new Username(account.username()));
    }

    @Override
    public Optional<DeletionRequest> pendingDeletion(UUID id, long credentialVersion) {
        return jdbc.sql("""
            select deletion_request_id, deletion_requested_at, purge_after
            from users
            where id = :id and credential_version = :credentialVersion and deletion_request_id is not null
            """)
            .param("id", id)
            .param("credentialVersion", credentialVersion)
            .query(
                (row, _) -> new DeletionRequest(
                    row.getObject("deletion_request_id", UUID.class),
                    row.getObject("deletion_requested_at", OffsetDateTime.class).toInstant(),
                    row.getObject("purge_after", OffsetDateTime.class).toInstant()))
            .optional();
    }

    @Override
    public Optional<Credentials> lock(UUID id) {
        return Optional.ofNullable(entityManager.find(AccountRow.class, id, LockModeType.PESSIMISTIC_WRITE))
            .map(AccountRow::toCredentials);
    }

    private static SessionAccount sessionAccount(ResultSet row) throws SQLException {
        OffsetDateTime suspendedAt = row.getObject("suspended_at", OffsetDateTime.class);
        return new SessionAccount(
            row.getString("username"),
            Account.usernameAccountAccess(
                row.getObject("deletion_request_id", UUID.class),
                suspendedAt == null ? null : suspendedAt.toInstant(),
                row.getBoolean("credential_reset_required")));
    }

    private record SessionAccount(String username, Account.Access access) {
    }
}
