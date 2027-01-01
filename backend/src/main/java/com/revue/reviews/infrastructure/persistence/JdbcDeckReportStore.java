package com.revue.reviews.infrastructure.persistence;

import com.revue.reviews.application.DeckReportStore;
import com.revue.reviews.domain.ReportReason;
import com.revue.shared.infrastructure.AfterCommit;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
class JdbcDeckReportStore implements DeckReportStore {
    private static final Logger LOG = LoggerFactory.getLogger(JdbcDeckReportStore.class);
    private static final String DECK = "deck";
    private static final String ACCOUNT = "account";
    private static final String NETWORK = "network";
    private static final String REPORTER = """
        where deck_id = :deck and (reporter_id = cast(:account as uuid) or reporter_network = :network)
        """;
    private final JdbcClient jdbc;

    JdbcDeckReportStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public Optional<ReportedDeck> lockDeck(String code) {
        Optional<Long> locked = jdbc.sql("""
            select d.id from decks d join deck_links l on l.deck_id = d.id where l.code = :code
            for no key update of d
            """).param("code", code).query(Long.class).optional();
        // A new statement, because the one that waited for the lock can't see a decision that was saved meanwhile.
        return locked.flatMap(this::reportedDeck);
    }

    private Optional<ReportedDeck> reportedDeck(long deckId) {
        return jdbc.sql("""
            select d.id, d.owner_id,
                exists (select 1 from kept_off_links k where k.deck_id = d.id)
                    or coalesce(l.checked_version = (select deck_version(d.id)), false) as decided
            from decks d join deck_links l on l.deck_id = d.id
            where d.id = :deck and l.turned_on and d.deletion_id is null
            """)
            .param(DECK, deckId)
            .query(
                (row, _) -> new ReportedDeck(
                    row.getLong("id"),
                    row.getObject("owner_id", UUID.class),
                    row.getBoolean("decided")))
            .optional();
    }

    @Override
    public Optional<ReportReason> earlierReport(long deckId, Reporter reporter) {
        return jdbc.sql("select reason from deck_reports " + REPORTER)
            .param(DECK, deckId)
            .param(ACCOUNT, reporter.account())
            .param(NETWORK, reporter.network())
            .query(String.class)
            .optional()
            .map(ReportReason::valueOf);
    }

    @Override
    public void save(long deckId, Reporter reporter, ReportReason reason, Instant now) {
        boolean repeated = jdbc
            .sql(
                "select exists (select 1 from deck_reports " + REPORTER
                    + " and reason = :reason and deck_version = deck_version(:deck))")
            .param(DECK, deckId)
            .param(ACCOUNT, reporter.account())
            .param(NETWORK, reporter.network())
            .param("reason", reason.name())
            .query(Boolean.class)
            .single();
        if (repeated) {
            return;
        }
        jdbc.sql("delete from deck_reports " + REPORTER)
            .param(DECK, deckId)
            .param(ACCOUNT, reporter.account())
            .param(NETWORK, reporter.network())
            .update();
        jdbc.sql("""
            insert into deck_reports (deck_id, reporter_id, reporter_network, reason, deck_version, created_at)
            values (:deck, cast(:account as uuid), :network, :reason, deck_version(:deck), :now)
            """)
            .param(DECK, deckId)
            .param(ACCOUNT, reporter.account())
            .param(NETWORK, reporter.network())
            .param("reason", reason.name())
            .param("now", now.atOffset(ZoneOffset.UTC))
            .update();
        AfterCommit.log(
            () -> LOG.atInfo()
                .addKeyValue("event.name", "deck.reported")
                .addKeyValue("event.outcome", "success")
                .addKeyValue("entity.type", DECK)
                .addKeyValue("entity.id", Long.toString(deckId))
                .addKeyValue("report.reason", reason)
                .addKeyValue("reporter.kind", reporter.account() == null ? "guest" : "student")
                .log("Shared deck reported"));
    }

    @Override
    public long seriousReports(long deckId) {
        return jdbc.sql("select count(*) from deck_reports where deck_id = :deck and reason <> 'WRONG_ANSWERS'")
            .param(DECK, deckId)
            .query(Long.class)
            .single();
    }

    @Override
    public boolean pauseLink(long deckId, Instant now) {
        boolean paused = jdbc.sql("""
            update deck_links set paused_at = :now
            where deck_id = :deck and paused_at is null and taken_down_at is null
            """).param(DECK, deckId).param("now", now.atOffset(ZoneOffset.UTC)).update() == 1;
        if (paused) {
            AfterCommit.log(
                () -> LOG.atInfo()
                    .addKeyValue("event.name", "deck.link_paused")
                    .addKeyValue("event.outcome", "success")
                    .addKeyValue("event.reason", "reports")
                    .addKeyValue("entity.type", DECK)
                    .addKeyValue("entity.id", Long.toString(deckId))
                    .addKeyValue("state.from", "on")
                    .addKeyValue("state.to", "waiting_for_check")
                    .log("Reports turned a deck link off until a check"));
        }
        return paused;
    }

    @Override
    public void markWrongAnswersSeen(UUID owner, long deckId) {
        jdbc.sql("""
            update deck_reports r set seen = true from decks d
            where d.id = r.deck_id and d.owner_id = :owner and r.deck_id = :deck and r.reason = 'WRONG_ANSWERS'
                and not r.seen
            """).param("owner", owner).param(DECK, deckId).update();
    }

    @Override
    public void eraseBefore(Instant cutoff) {
        jdbc.sql("delete from deck_reports where created_at < :cutoff")
            .param("cutoff", cutoff.atOffset(ZoneOffset.UTC))
            .update();
    }
}
