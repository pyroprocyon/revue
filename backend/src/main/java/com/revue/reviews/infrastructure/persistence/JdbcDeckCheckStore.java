package com.revue.reviews.infrastructure.persistence;

import com.revue.reviews.application.DeckCheckStore;
import com.revue.reviews.domain.ReportReason;
import com.revue.shared.infrastructure.AfterCommit;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
class JdbcDeckCheckStore implements DeckCheckStore {
    private static final Logger LOG = LoggerFactory.getLogger(JdbcDeckCheckStore.class);
    private static final String DECK = "deck";
    private static final String NOW = "now";
    private static final String DAY = "day";
    private static final String TITLE = "title";
    private static final String SHARER = "sharer";
    private static final String LINK = "link";
    private static final String FIRST_COPIES = "firstCopies";
    /** Anyone who deletes an account or never chose a username still had a deck to check. */
    private static final String SHARER_NAME = "coalesce(u.username, 'a student') as sharer";
    private static final String LINK_STATE = """
        case
            when exists (select 1 from kept_off_links k where k.deck_id = l.deck_id) then 'KEPT_OFF'
            when l.paused_at is not null then 'PAUSED'
            when exists (select 1 from open_deck_links o where o.deck_id = l.deck_id) then 'ON'
            else 'OFF'
        end as link
        """;
    private static final String SAVED_BY = """
        (select count(distinct copy.owner_id) from decks copy
            where l.deck_id in (copy.original_deck_id, copy.copied_deck_id)) as saved_by
        """;
    private static final String DECKS = "select l.deck_id, d.title, " + SHARER_NAME + ", " + LINK_STATE + ", "
        + SAVED_BY + """
                , coalesce(serious.people, 0) as people, serious.main_reason, coalesce(serious.urgent, false) as urgent,
                l.checked_copies, d.deletion_id
            from deck_links l join decks d on d.id = l.deck_id join users u on u.id = d.owner_id
            left join lateral (
                select count(*) as people, mode() within group (order by r.reason) as main_reason,
                    bool_or(r.reason in (:firstReports)) as urgent
                from deck_reports r where r.deck_id = l.deck_id and r.reason <> 'WRONG_ANSWERS'
            ) serious on true
            """;
    /** Looks for copies that are still shared only among the few decks that need a check, because that is slow. */
    private static final String WAITING = "with due as materialized (select * from (" + DECKS + """
            where not exists (select 1 from kept_off_links k where k.deck_id = l.deck_id)
        ) shared where link = 'PAUSED' or urgent or saved_by >= greatest(:firstCopies, 2 * checked_copies))
        select * from due
        where link = 'ON' or (link = 'PAUSED' and deletion_id is null)
            or exists (select 1 from deck_copies(due.deck_id) copy join open_deck_links o on o.deck_id = copy.id)
        order by link <> 'PAUSED', people desc, saved_by desc, deck_id limit :limit
        """;
    private static final String ORIGINALS = DECKS + """
        where l.deck_id in (select original_deck_id from decks where id in (:decks)) and l.deck_id not in (:decks)
            and exists (select 1 from open_deck_links o where o.deck_id = l.deck_id)
            and l.checked_version is distinct from deck_version(l.deck_id)
        order by l.deck_id
        """;
    private final JdbcClient jdbc;

    JdbcDeckCheckStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public List<WaitingDeck> waitingDecks(int limit) {
        return jdbc.sql(WAITING)
            .param("firstReports", ReportReason.namesForNextEmail())
            .param(FIRST_COPIES, FIRST_COPIES_TO_CHECK)
            .param("limit", limit)
            .query(JdbcDeckCheckStore::toWaitingDeck)
            .list();
    }

    @Override
    public List<WaitingDeck> originalsOf(List<Long> deckIds) {
        if (deckIds.isEmpty()) {
            return List.of();
        }
        return jdbc.sql(ORIGINALS)
            .param("firstReports", ReportReason.namesForNextEmail())
            .param("decks", deckIds)
            .query(JdbcDeckCheckStore::toWaitingDeck)
            .list();
    }

    private static WaitingDeck toWaitingDeck(ResultSet row, int index) throws SQLException {
        String mainReason = row.getString("main_reason");
        return new WaitingDeck(
            row.getLong("deck_id"),
            row.getString(TITLE),
            row.getString(SHARER),
            LinkState.valueOf(row.getString(LINK)),
            row.getLong("people"),
            mainReason == null ? null : ReportReason.valueOf(mainReason),
            row.getLong("saved_by"));
    }

    @Override
    public boolean claimEmail(LocalDate day) {
        return jdbc.sql("insert into deck_check_emails (sent_on) values (:day) on conflict do nothing")
            .param(DAY, day)
            .update() == 1;
    }

    @Override
    public void releaseEmail(LocalDate day) {
        jdbc.sql("delete from deck_check_emails where sent_on = :day").param(DAY, day).update();
    }

    @Override
    public void saveSecret(String secretHash, long deckId, Instant expiresAt) {
        jdbc.sql("insert into deck_checks (secret_hash, deck_id, expires_at) values (:hash, :deck, :expires)")
            .param("hash", secretHash)
            .param(DECK, deckId)
            .param("expires", databaseTime(expiresAt))
            .update();
    }

    @Override
    public void forgetOld(Instant now, LocalDate oldestDay) {
        jdbc.sql("delete from deck_checks where expires_at <= :now").param(NOW, databaseTime(now)).update();
        jdbc.sql("delete from deck_check_emails where sent_on < :day").param(DAY, oldestDay).update();
    }

    @Override
    public Optional<Long> deckOf(String secretHash, Instant now) {
        return jdbc.sql("select deck_id from deck_checks where secret_hash = :hash and expires_at > :now")
            .param("hash", secretHash)
            .param(NOW, databaseTime(now))
            .query(Long.class)
            .optional();
    }

    @Override
    public Optional<CheckedDeck> deck(long deckId, int keptOffDecksThatEndSharing) {
        return jdbc.sql("select d.title, " + SHARER_NAME + ", " + LINK_STATE + ", " + SAVED_BY + """
            , version.now as version, l.checked_version is not distinct from version.now
                    and not exists (
                        select 1 from deck_reports r where r.deck_id = d.id and r.reason <> 'WRONG_ANSWERS'
                    )
                    and (select count(distinct copy.owner_id) from decks copy
                        where l.deck_id in (copy.original_deck_id, copy.copied_deck_id))
                        < greatest(:firstCopies, 2 * l.checked_copies) as left_on,
                exists (
                    select 1 from deck_reports r
                    where r.deck_id = d.id and r.reason <> 'WRONG_ANSWERS' and r.deck_version <> version.now
                ) as changed_after_reports,
                (select count(*) from kept_off_decks k where k.owner_id = d.owner_id and k.deck_id <> d.id) + 1
                    >= :most as ends_sharing,
                original.title as source_title, original.sharer as source_sharer
            from deck_links l join decks d on d.id = l.deck_id join users u on u.id = d.owner_id
            cross join lateral (select deck_version(d.id) as now) version
            left join open_deck_links original on original.deck_id = d.original_deck_id
            where d.id = :deck
            """)
            .param(DECK, deckId)
            .param("most", keptOffDecksThatEndSharing)
            .param(FIRST_COPIES, FIRST_COPIES_TO_CHECK)
            .query(
                (row, _) -> new CheckedDeck(
                    row.getString(TITLE),
                    row.getString(SHARER),
                    LinkState.valueOf(row.getString(LINK)),
                    row.getBoolean("left_on"),
                    row.getLong("saved_by"),
                    reports(deckId),
                    row.getBoolean("changed_after_reports"),
                    row.getBoolean("ends_sharing"),
                    toSource(row),
                    row.getString("version"),
                    cards(deckId)))
            .optional();
    }

    private static @Nullable Source toSource(ResultSet row) throws SQLException {
        String title = row.getString("source_title");
        return title == null ? null : new Source(title, row.getString("source_sharer"));
    }

    private Map<ReportReason, Long> reports(long deckId) {
        return jdbc.sql("select reason, count(*) as people from deck_reports where deck_id = :deck group by reason")
            .param(DECK, deckId)
            .query(rows -> {
                Map<ReportReason, Long> people = new EnumMap<>(ReportReason.class);
                while (rows.next()) {
                    people.put(ReportReason.valueOf(rows.getString("reason")), rows.getLong("people"));
                }
                return people;
            });
    }

    private List<Card> cards(long deckId) {
        return jdbc.sql("""
            select question, answer, explanation, memory_hook from cards
            where deck_id = :deck and retired_at is null order by id
            """)
            .param(DECK, deckId)
            .query(
                (row, _) -> new Card(
                    row.getString("question"),
                    row.getString("answer"),
                    row.getString("explanation"),
                    row.getString("memory_hook")))
            .list();
    }

    @Override
    public Optional<String> lockVersion(long deckId) {
        boolean found = jdbc.sql("select id from decks where id = :deck for no key update")
            .param(DECK, deckId)
            .query(Long.class)
            .optional()
            .isPresent();
        return found
            ? Optional.of(jdbc.sql("select deck_version(:deck)").param(DECK, deckId).query(String.class).single())
            : Optional.empty();
    }

    @Override
    public Set<UUID> keepOff(long deckId, Instant now) {
        jdbc.sql("""
            insert into kept_off_links (deck_id, kept_off_deck_id)
            select :deck, :deck union select copy.id, :deck from deck_copies(:deck) copy
            on conflict do nothing
            """).param(DECK, deckId).update();
        jdbc.sql("update deck_links set taken_down_at = :now, paused_at = null where deck_id = :deck")
            .param(DECK, deckId)
            .param(NOW, databaseTime(now))
            .update();
        jdbc.sql("""
            insert into kept_off_decks (deck_id, owner_id, kept_off_at)
            select id, owner_id, :now from decks where id = :deck on conflict do nothing
            """).param(DECK, deckId).param(NOW, databaseTime(now)).update();
        eraseSeriousReports(deckId);
        logDecision(deckId, "kept_off");
        return linkOwners(deckId);
    }

    @Override
    public Set<UUID> leaveOn(long deckId, String version) {
        jdbc.sql("delete from kept_off_links where :deck in (deck_id, kept_off_deck_id)").param(DECK, deckId).update();
        jdbc.sql("""
            update deck_links l set taken_down_at = null, paused_at = null, checked_version = :version,
                checked_copies = (select count(distinct copy.owner_id) from decks copy
                    where l.deck_id in (copy.original_deck_id, copy.copied_deck_id))
            where deck_id = :deck
            """).param(DECK, deckId).param("version", version).update();
        jdbc.sql("delete from kept_off_decks where deck_id = :deck").param(DECK, deckId).update();
        eraseSeriousReports(deckId);
        logDecision(deckId, "left_on");
        return linkOwners(deckId);
    }

    private Set<UUID> linkOwners(long deckId) {
        return jdbc.sql("""
            select d.owner_id from decks d join deck_links l on l.deck_id = d.id
            where d.id = :deck or d.id in (select id from deck_copies(:deck))
            """).param(DECK, deckId).query(UUID.class).set();
    }

    private void eraseSeriousReports(long deckId) {
        jdbc.sql("delete from deck_reports where deck_id = :deck and reason <> 'WRONG_ANSWERS'")
            .param(DECK, deckId)
            .update();
    }

    private static void logDecision(long deckId, String decision) {
        AfterCommit.log(
            () -> LOG.atInfo()
                .addKeyValue("event.name", "deck.link_checked")
                .addKeyValue("event.outcome", "success")
                .addKeyValue("entity.type", DECK)
                .addKeyValue("entity.id", Long.toString(deckId))
                .addKeyValue("state.to", decision)
                .log("The maintainer checked a shared deck"));
    }

    private static OffsetDateTime databaseTime(Instant instant) {
        return instant.atOffset(ZoneOffset.UTC);
    }
}
