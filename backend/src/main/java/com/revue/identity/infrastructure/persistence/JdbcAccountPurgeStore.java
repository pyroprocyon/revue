package com.revue.identity.infrastructure.persistence;

import com.revue.identity.application.StudyDataErasure;
import com.revue.shared.infrastructure.AfterCommit;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** Erases accounts past their deletion deadline and keeps the journal that a restored backup needs. */
@Repository
class JdbcAccountPurgeStore {
    private static final Logger LOG = LoggerFactory.getLogger(JdbcAccountPurgeStore.class);
    private static final int PURGE_TIMEOUT_SECONDS = 60;

    private final JdbcTemplate jdbc;
    private final StudyDataErasure studyData;

    JdbcAccountPurgeStore(JdbcTemplate jdbc, StudyDataErasure studyData) {
        this.jdbc = jdbc;
        this.studyData = studyData;
    }

    record OverdueDeletion(UUID accountId, UUID requestId, OffsetDateTime deadline) {
    }

    List<OverdueDeletion> overdue(Instant now, @Nullable OverdueDeletion after, int limit) {
        var lastDeadline = after == null ? null : after.deadline();
        var lastAccount = after == null ? null : after.accountId();
        return jdbc.query("""
            select id, deletion_request_id, purge_after from users
            where purge_after <= ?
                and (cast(? as timestamptz) is null or
                    (purge_after, id) > (cast(? as timestamptz), cast(? as uuid)))
            order by purge_after, id limit ?
            """, (row, _) -> toOverdueDeletion(row), databaseTime(now), lastDeadline, lastDeadline, lastAccount, limit);
    }

    /** Returns false when another transaction holds the account or its request is no longer due. */
    @Transactional(timeout = PURGE_TIMEOUT_SECONDS)
    public boolean purge(OverdueDeletion deletion, Instant now) {
        if (!lockIfStillOverdue(deletion, now)) {
            return false;
        }
        studyData.eraseStudyData(deletion.accountId());
        jdbc.update("delete from users where id = ?", deletion.accountId());
        jdbc.update("""
            insert into account_deletions(user_id, request_id, event, occurred_at, purge_after)
            values (?, ?, 'PURGED', ?, ?)
            """, deletion.accountId(), deletion.requestId(), databaseTime(now), deletion.deadline());
        AfterCommit.log(() -> logPurged(deletion));
        return true;
    }

    private boolean lockIfStillOverdue(OverdueDeletion deletion, Instant now) {
        return !jdbc.queryForList("""
            select id from users where id = ? and deletion_request_id = ? and purge_after <= ? for update skip locked
            """, UUID.class, deletion.accountId(), deletion.requestId(), databaseTime(now)).isEmpty();
    }

    Optional<Instant> oldestOverdueDeadline(Instant now) {
        return Optional
            .ofNullable(
                jdbc.queryForObject(
                    "select min(purge_after) from users where purge_after <= ?",
                    OffsetDateTime.class,
                    databaseTime(now)))
            .map(OffsetDateTime::toInstant);
    }

    void forgetDeletionsFinishedBefore(Instant cutoff) {
        jdbc.update("""
            delete from account_deletions where user_id in (
                select user_id from (
                    select distinct on (user_id) user_id, event, occurred_at
                    from account_deletions order by user_id, id desc
                ) newest
                where event <> 'SCHEDULED' and occurred_at < ?
            )
            """, databaseTime(cutoff));
    }

    private static OverdueDeletion toOverdueDeletion(ResultSet row) throws SQLException {
        return new OverdueDeletion(
            row.getObject("id", UUID.class),
            row.getObject("deletion_request_id", UUID.class),
            row.getObject("purge_after", OffsetDateTime.class));
    }

    private static OffsetDateTime databaseTime(Instant instant) {
        return instant.atOffset(ZoneOffset.UTC);
    }

    // The request ID and deadline let an operator rebuild a lost journal from the logs.
    private static void logPurged(OverdueDeletion deletion) {
        LOG.atInfo()
            .addKeyValue("event.name", "account.purged")
            .addKeyValue("event.outcome", "success")
            .addKeyValue("entity.type", "account")
            .addKeyValue("entity.id", deletion.accountId().toString())
            .addKeyValue("deletion.request_id", deletion.requestId().toString())
            .addKeyValue("deletion.purge_after", deletion.deadline().toInstant().toString())
            .addKeyValue("state.from", "DELETION_PENDING")
            .addKeyValue("state.to", "ABSENT")
            .log("Account and its study data erased");
    }
}
