package com.revue.identity.infrastructure.persistence;

import com.revue.identity.application.PasswordResetStore;
import com.revue.identity.domain.EmailAddress;
import com.revue.identity.domain.PasswordHash;
import com.revue.shared.infrastructure.AfterCommit;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** Saves the replacement hash and session revocation in the same database update. */
@Repository
class JdbcPasswordResetStore implements PasswordResetStore {
    private static final Logger LOG = LoggerFactory.getLogger(JdbcPasswordResetStore.class);

    private final JdbcTemplate jdbc;

    JdbcPasswordResetStore(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    @Transactional(timeout = 5)
    public Optional<Replaced> replace(
        UUID accountId,
        long expectedVersion,
        PasswordHash replacement,
        ReplacedBy replacedBy) {
        Optional<Replaced> replaced = jdbc.query("""
            update users
            set password_hash = ?, credential_version = credential_version + 1, credential_reset_required = false
            where id = ? and credential_version = ? and username is not null
                and suspended_at is null and (purge_after is null or purge_after > clock_timestamp())
            returning email
            """, (row, _) -> replaced(row.getString("email")), replacement.value(), accountId, expectedVersion)
            .stream()
            .findFirst();
        if (replaced.isPresent()) {
            AfterCommit.log(
                () -> LOG.atInfo()
                    .addKeyValue("event.name", eventName(replacedBy))
                    .addKeyValue("event.outcome", "success")
                    .addKeyValue("entity.type", "account_credential_version")
                    .addKeyValue("entity.id", accountId.toString())
                    .addKeyValue("state.from", expectedVersion)
                    .addKeyValue("state.to", expectedVersion + 1)
                    .log("Password replacement committed and prior credential versions invalidated"));
        }
        return replaced;
    }

    private static Replaced replaced(@Nullable String email) {
        return new Replaced(email == null ? null : new EmailAddress(email));
    }

    private static String eventName(ReplacedBy replacedBy) {
        return switch (replacedBy) {
            case LEARNER -> "account.password_changed";
            case OPERATOR -> "account.password_reset";
        };
    }
}
