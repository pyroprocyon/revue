package com.revue.identity.infrastructure.persistence;

import com.revue.identity.application.AccountDeletionStore;
import com.revue.identity.domain.Account;
import com.revue.identity.domain.DeletionRequest;
import com.revue.identity.infrastructure.persistence.JdbcDeletionJournal.Entry;
import com.revue.identity.infrastructure.persistence.JdbcDeletionJournal.Event;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Objects;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** Saves an account's deletion fields and credential version together with the journal row. */
@Repository
class JdbcAccountDeletionStore implements AccountDeletionStore {
    private final JdbcTemplate jdbc;
    private final JdbcDeletionJournal journal;

    JdbcAccountDeletionStore(JdbcTemplate jdbc, JdbcDeletionJournal journal) {
        this.jdbc = jdbc;
        this.journal = journal;
    }

    @Override
    public void saveScheduled(Account before, Account after, Instant scheduledAt) {
        save(Event.SCHEDULED, after.deletion(), before, after, scheduledAt);
    }

    @Override
    public void saveCancelled(Account before, Account after, Instant cancelledAt) {
        save(Event.CANCELLED, before.deletion(), before, after, cancelledAt);
    }

    private void save(Event event, @Nullable DeletionRequest changed, Account before, Account after, Instant at) {
        var request = Objects.requireNonNull(changed);
        var waiting = after.deletion();
        jdbc.update(
            """
                update users
                set deletion_request_id = ?, deletion_requested_at = ?, purge_after = ?, credential_version = ?
                where id = ?
                """,
            waiting == null ? null : waiting.id(),
            waiting == null ? null : waiting.requestedAt().atOffset(ZoneOffset.UTC),
            waiting == null ? null : waiting.purgeAfter().atOffset(ZoneOffset.UTC),
            after.credentialVersion(),
            after.id());
        journal.append(
            new Entry(event, after.id(), request.id(), request.purgeAfter(), at),
            before.accessAt(at).name(),
            after.accessAt(at).name());
    }
}
