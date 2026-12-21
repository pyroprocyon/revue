package com.revue.identity.infrastructure.persistence;

import com.revue.shared.infrastructure.AfterCommit;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * Records each deletion event twice: in the journal, which a restored backup needs, and in the logs after commit, from
 * which an operator can rebuild a lost journal. Runs in the caller's transaction.
 */
@Repository
class JdbcDeletionJournal {
    private static final Logger LOG = LoggerFactory.getLogger(JdbcDeletionJournal.class);

    private final JdbcTemplate jdbc;

    JdbcDeletionJournal(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    enum Event {
        SCHEDULED("account.deletion_scheduled", "Account deletion scheduled"),
        CANCELLED("account.deletion_cancelled", "Account deletion cancelled"),
        PURGED("account.purged", "Account and its study data erased");

        private final String logName;
        private final String logMessage;

        Event(String logName, String logMessage) {
            this.logName = logName;
            this.logMessage = logMessage;
        }
    }

    record Entry(Event event, UUID accountId, UUID requestId, Instant deadline, Instant occurredAt) {
    }

    void append(Entry entry, String stateBefore, String stateAfter) {
        jdbc.update(
            """
                insert into account_deletions(user_id, request_id, event, occurred_at, purge_after)
                values (?, ?, ?, ?, ?)
                """,
            entry.accountId(),
            entry.requestId(),
            entry.event().name(),
            entry.occurredAt().atOffset(ZoneOffset.UTC),
            entry.deadline().atOffset(ZoneOffset.UTC));
        AfterCommit.log(
            () -> LOG.atInfo()
                .addKeyValue("event.name", entry.event().logName)
                .addKeyValue("event.outcome", "success")
                .addKeyValue("entity.type", "account")
                .addKeyValue("entity.id", entry.accountId().toString())
                .addKeyValue("deletion.request_id", entry.requestId().toString())
                .addKeyValue("deletion.purge_after", entry.deadline().toString())
                .addKeyValue("state.from", stateBefore)
                .addKeyValue("state.to", stateAfter)
                .log(entry.event().logMessage));
    }
}
