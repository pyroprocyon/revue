package com.revue.identity.infrastructure.persistence;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Tells the sender whether a waiting email still matters, and records which codes the email service accepted. */
@Repository
public class JdbcEmailDeliveryStore {
    private final JdbcClient jdbc;

    public JdbcEmailDeliveryStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** False once the code was used, replaced or cancelled, or the account's password or deletion state changed. */
    public boolean codeIsCurrent(UUID challengeId) {
        return jdbc.sql("""
            select exists (
                select 1 from auth_challenges code join users account on account.id = code.user_id
                where code.id = :id and code.consumed_at is null
                    and code.credential_version = account.credential_version
            )
            """).param("id", challengeId).query(Boolean.class).single();
    }

    public boolean accountExists(UUID accountId) {
        return jdbc.sql("select exists (select 1 from users where id = :id)")
            .param("id", accountId)
            .query(Boolean.class)
            .single();
    }

    /** Call it only once the email service accepts the email. A code without this time may still have been sent. */
    public void recordCodeSent(UUID challengeId, Instant sentAt) {
        jdbc.sql("update auth_challenges set sent_at = :sentAt where id = :id")
            .param("sentAt", sentAt.atOffset(ZoneOffset.UTC))
            .param("id", challengeId)
            .update();
    }
}
