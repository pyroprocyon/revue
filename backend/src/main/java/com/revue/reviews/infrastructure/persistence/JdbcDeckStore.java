package com.revue.reviews.infrastructure.persistence;

import com.revue.reviews.application.DeckProblem;
import com.revue.reviews.application.DeckService;
import com.revue.reviews.application.DeckStore;
import com.revue.reviews.domain.CardText;
import com.revue.reviews.domain.DeckTitle;
import com.revue.shared.infrastructure.AfterCommit;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.UnaryOperator;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.slf4j.spi.LoggingEventBuilder;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

/** PostgreSQL personal decks and cards. The service's learner lock serializes one owner's changes. */
@Repository
public class JdbcDeckStore implements DeckStore {
    private static final Logger LOG = LoggerFactory.getLogger(JdbcDeckStore.class);
    private static final String ARCHIVED = "archived";
    private static final String ABSENT = "absent";
    private static final String MATCHES_REQUEST = "matches_request";
    private static final String OWNER = "owner";
    private static final String PENDING_DELETION = "pending_deletion";
    private static final String PRESENT = "present";
    private static final String REQUEST_ID = "request_id";
    private static final String DECK_ID = "deck_id";
    private static final String CARD_COUNT = "card_count";
    private static final String UNDO_UNTIL = "undo_until";
    private static final String REQUEST = "request";
    private static final String TITLE = "title";
    private static final String CONTENT_VERSION = "content_version";
    private static final String CARD_IDS = "cardIds";
    private static final String NOW = "now";
    private static final String OWNED_CARDS = """
        select c.id, c.question, c.answer, c.explanation, c.memory_hook, c.source, c.content_version
        from cards c join decks d on d.id = c.deck_id
        where d.owner_id = ? and d.deletion_id is null and c.retired_at is null
        """;
    private static final String SELECTED_DECKS = "select id from decks where owner_id = :owner and id in (:deckIds)";
    private static final String SELECTED_CARDS = "select id from cards where deck_id in (" + SELECTED_DECKS + ")";
    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate named;
    private final JdbcCardBrowser browser;
    private final JdbcAceStore aces;

    public JdbcDeckStore(JdbcTemplate jdbc, Clock clock, JdbcAceStore aces) {
        this.jdbc = jdbc;
        this.named = new NamedParameterJdbcTemplate(jdbc);
        this.browser = new JdbcCardBrowser(jdbc, clock);
        this.aces = aces;
    }

    @Override
    public void setArchived(UUID owner, long deckId, boolean archived) {
        int changed = jdbc.update("""
            update decks set archived = ?, updated_at = clock_timestamp()
            where owner_id = ? and id = ? and deletion_id is null and archived <> ?
            """, archived, owner, deckId, archived);
        if (changed == 1) {
            logArchiveChange(owner, Long.toString(deckId), archived);
        } else if (!ownsDeck(owner, deckId)) {
            throw new DeckProblem(DeckProblem.Kind.NOT_FOUND);
        }
    }

    @Override
    public void setArchived(UUID owner, List<ActionTarget> decks, boolean archived) {
        var selection = requireMatchingSelection(owner, decks).addValue(ARCHIVED, archived);
        var changed = named.queryForList("""
            update decks set archived = :archived, updated_at = clock_timestamp()
            where owner_id = :owner and id in (:deckIds) and deletion_id is null and archived <> :archived
            returning id
            """, selection, String.class);
        changed.forEach(id -> logArchiveChange(owner, id, archived));
    }

    private static void logArchiveChange(UUID owner, String id, boolean archived) {
        logAfterCommit(
            archived ? "deck.archived" : "deck.restored",
            "deck",
            id,
            owner,
            archived ? "active" : ARCHIVED,
            archived ? ARCHIVED : "active");
    }

    private void recordCreation(
        UUID owner,
        @Nullable UUID requestId,
        @Nullable Long parentId,
        String createdId,
        String[] fields) {
        if (requestId != null) {
            jdbc.update("""
                insert into deck_creation_requests(owner_id, request_id, parent_deck_id, created_id, request_hash)
                values (?, ?, ?, ?, sha256(array_send(?::text[])))
                """, owner, requestId, parentId, Long.parseLong(createdId), fields);
        }
    }

    @Override
    public Optional<Deck> replayDeck(UUID owner, UUID requestId, DeckTitle title) {
        return jdbc.query("""
            select d.id, d.title, d.archived,
                (select count(*) from cards where deck_id = d.id and retired_at is null) as card_count,
                r.request_hash = sha256(array_send(?::text[])) as matches_request
            from deck_creation_requests r left join decks d
            on r.parent_deck_id is null and d.id = r.created_id and d.owner_id = r.owner_id and d.deletion_id is null
            where r.owner_id = ? and r.request_id = ?
            """, (row, index) -> toDeck(matchingCreation(row), index), new String[] {title.value()}, owner, requestId)
            .stream()
            .findFirst();
    }

    @Override
    public Optional<Card> replayCard(UUID owner, UUID requestId, long deckId, CardText text) {
        return jdbc.query("""
            select c.id, c.question, c.answer, c.explanation, c.memory_hook, c.source, c.content_version,
                r.request_hash = sha256(array_send(?::text[])) as matches_request
            from deck_creation_requests r left join cards c
            on c.deck_id = r.parent_deck_id and c.deck_id = ? and c.id = r.created_id and c.retired_at is null
            where r.owner_id = ? and r.request_id = ?
            """, (row, index) -> toCard(matchingCreation(row), index), creationFields(text), deckId, owner, requestId)
            .stream()
            .findFirst();
    }

    @Override
    public Optional<CardImport> replayImport(UUID owner, UUID requestId, long deckId, List<CardText> cards) {
        return jdbc.query("""
            select deck_id, imported_cards,
                deck_id = ? and request_hash = sha256(array_send(?::text[])) as matches_request
            from deck_import_requests
            where owner_id = ? and request_id = ?
            """, JdbcDeckStore::toMatchingImport, deckId, importFields(cards), owner, requestId).stream().findFirst();
    }

    private static CardImport toMatchingImport(ResultSet row, int index) throws SQLException {
        if (!row.getBoolean(MATCHES_REQUEST)) {
            throw new DeckProblem(DeckProblem.Kind.CREATE_CONFLICT);
        }
        return new CardImport(row.getString(DECK_ID), row.getInt("imported_cards"));
    }

    private static String[] importFields(List<CardText> cards) {
        return cards.stream().flatMap(card -> Arrays.stream(creationFields(card))).toArray(String[]::new);
    }

    private static ResultSet matchingCreation(ResultSet row) throws SQLException {
        if (row.getObject("id") == null || !row.getBoolean(MATCHES_REQUEST)) {
            throw new DeckProblem(DeckProblem.Kind.CREATE_CONFLICT);
        }
        return row;
    }

    private static String[] creationFields(CardText text) {
        return new String[] {text.question(), text.answer(), text.explanation(), text.memoryHook(), text.source()};
    }

    private static final String TEXT_BYTES = """
        octet_length(c.question) + octet_length(c.answer) + coalesce(octet_length(c.explanation), 0)
            + coalesce(octet_length(c.memory_hook), 0) + coalesce(octet_length(c.source), 0)
        """;

    @Override
    public StorageUse storageUse(UUID owner, Instant now) {
        return named.queryForObject(
            """
                with owned_decks as (
                    select d.id, d.deletion_id is null or exists (
                        select 1 from deck_deletions r
                        where r.owner_id = d.owner_id and r.request_id = d.deletion_id and r.undo_until > :now
                    ) as counted
                    from decks d where d.owner_id = :owner
                ), owned_cards as (
                    select d.counted and (c.deletion_id is null or exists (
                        select 1 from card_deletions r
                        where r.deck_id = c.deck_id and r.request_id = c.deletion_id and r.undo_until > :now
                    )) as counted,
                """ + TEXT_BYTES + """
                     as text_bytes
                    from owned_decks d join cards c on c.deck_id = d.id
                )
                select counted_decks, stored_decks, counted_cards, stored_cards, counted_bytes, stored_bytes
                from (
                    select count(*) filter (where counted) as counted_decks, count(*) as stored_decks from owned_decks
                ) deck_use cross join (
                    select count(*) filter (where counted) as counted_cards, count(*) as stored_cards,
                        coalesce(sum(text_bytes) filter (where counted), 0) as counted_bytes,
                        coalesce(sum(text_bytes), 0) as stored_bytes
                    from owned_cards
                ) card_use
                """,
            new MapSqlParameterSource(OWNER, owner).addValue(NOW, databaseTime(now)),
            (row, _) -> new StorageUse(
                new Storage(row.getLong("counted_decks"), row.getLong("counted_cards"), row.getLong("counted_bytes")),
                new Storage(row.getLong("stored_decks"), row.getLong("stored_cards"), row.getLong("stored_bytes"))));
    }

    @Override
    public List<ReservedCapacity> reservedCapacity(UUID owner, Instant now) {
        return jdbc.query(
            """
                select r.undo_until, count(*) as decks, 0::bigint as cards, 0::bigint as text_bytes
                from deck_deletions r
                join decks d on d.owner_id = r.owner_id and d.deletion_id = r.request_id
                where r.owner_id = ? and r.undo_until > ? and r.restored_at is null and r.purged_at is null
                group by r.undo_until
                union all
                select least(deck_receipt.undo_until, card_receipt.undo_until) as undo_until, 0::bigint, count(*),
                    sum(
                """ + TEXT_BYTES + """
                )
                from decks d join cards c on c.deck_id = d.id
                left join deck_deletions deck_receipt
                    on deck_receipt.owner_id = d.owner_id and deck_receipt.request_id = d.deletion_id
                left join card_deletions card_receipt
                    on card_receipt.deck_id = c.deck_id and card_receipt.request_id = c.deletion_id
                where d.owner_id = ? and least(deck_receipt.undo_until, card_receipt.undo_until) > ?
                group by least(deck_receipt.undo_until, card_receipt.undo_until)
                order by undo_until
                """,
            (row, _) -> new ReservedCapacity(
                row.getObject(UNDO_UNTIL, OffsetDateTime.class).toInstant(),
                new Storage(row.getLong("decks"), row.getLong("cards"), row.getLong("text_bytes"))),
            owner,
            databaseTime(now),
            owner,
            databaseTime(now));
    }

    private static final String EXPIRED_DECKS = """
        select d.id from decks d
        join deck_deletions r on r.owner_id = d.owner_id and r.request_id = d.deletion_id
        where d.owner_id = :owner and r.undo_until <= :now
        """;
    private static final String EXPIRED_CARDS = """
        select c.id from decks d join cards c on c.deck_id = d.id
        left join deck_deletions deck_receipt
            on deck_receipt.owner_id = d.owner_id and deck_receipt.request_id = d.deletion_id
        left join card_deletions card_receipt
            on card_receipt.deck_id = c.deck_id and card_receipt.request_id = c.deletion_id
        where d.owner_id = :owner and least(deck_receipt.undo_until, card_receipt.undo_until) <= :now
        """;

    @Override
    public void clearExpiredDeletions(UUID owner, Instant now) {
        var expired = new MapSqlParameterSource(OWNER, owner).addValue(NOW, databaseTime(now));
        final int cardDeletions = named.update("""
            update card_deletions r set purged_at = :now from decks d
            where d.id = r.deck_id and d.owner_id = :owner and r.undo_until <= :now
                and r.restored_at is null and r.purged_at is null
            """, expired);
        final int deckDeletions = named.update("""
            update deck_deletions set purged_at = :now
            where owner_id = :owner and undo_until <= :now and restored_at is null and purged_at is null
            """, expired);
        aces.keepStudyHistory(owner, named.queryForList(EXPIRED_CARDS, expired, Long.class));
        named.update("delete from review_logs where card_id in (" + EXPIRED_CARDS + ")", expired);
        named.update("delete from schedules where card_id in (" + EXPIRED_CARDS + ")", expired);
        int cards = named.update("delete from cards where id in (" + EXPIRED_CARDS + ")", expired);
        int decks = named.update("delete from decks where id in (" + EXPIRED_DECKS + ")", expired);
        logAfterCommit(
            "account.expired_deletions_cleared",
            "account",
            owner.toString(),
            owner,
            PENDING_DELETION,
            ABSENT,
            event -> event.addKeyValue("deletion.count", cardDeletions + deckDeletions)
                .addKeyValue("card.count", cards)
                .addKeyValue("deck.count", decks));
    }

    @Override
    public Deck createDeck(UUID owner, DeckTitle title, @Nullable UUID requestId) {
        Deck created = jdbc.queryForObject("""
            insert into decks(owner_id, title, created_at, updated_at)
            values (?, ?, clock_timestamp(), clock_timestamp())
            returning id, title, archived, 0 as card_count
            """, JdbcDeckStore::toDeck, owner, title.value());
        recordCreation(owner, requestId, null, created.id(), new String[] {title.value()});
        logAfterCommit("deck.created", "deck", created.id(), owner, ABSENT, PRESENT);
        return created;
    }

    @Override
    public DeckList decks(UUID owner, Instant now) {
        return jdbc.query(
            """
                select d.id, d.title, d.archived,
                    (select count(*) from cards where deck_id = d.id and retired_at is null) as card_count,
                    null::uuid as request_id, null::bigint[] as deck_ids, null::timestamptz as deleted_at, null::timestamptz as undo_until,
                    false as restored, null::text as first_title
                from decks d where d.owner_id = ? and d.deletion_id is null
                union all
                select null, null, null, null, r.request_id, pending.ids, r.deleted_at, r.undo_until, false,
                    pending.first_title
                from deck_deletions r
                cross join lateral (
                    select array_agg(d.id order by d.id) as ids, (array_agg(d.title order by d.id))[1] as first_title
                    from decks d where d.owner_id = r.owner_id and d.deletion_id = r.request_id
                ) pending
                where r.owner_id = ? and r.undo_until > ? and r.deleted_at > ?
                    and r.restored_at is null and r.purged_at is null
                order by id, undo_until, request_id
                """,
            (ResultSetExtractor<DeckList>) rows -> toDeckList(rows, now),
            owner,
            owner,
            databaseTime(now),
            databaseTime(now.minusSeconds(90)));
    }

    @Override
    public List<RecentDeckDeletion> recentlyDeletedDecks(UUID owner, Instant now) {
        return jdbc.query(
            """
                select r.request_id, r.undo_until, count(*) as deck_count, min(d.id) as first_id,
                    (array_agg(d.title order by d.id))[1] as first_title,
                    sum((select count(*) from cards c where c.deck_id = d.id and c.retired_at is null)) as card_count
                from deck_deletions r join decks d on d.owner_id = r.owner_id and d.deletion_id = r.request_id
                where r.owner_id = ? and r.undo_until > ? and r.restored_at is null and r.purged_at is null
                group by r.request_id, r.undo_until, r.deleted_at
                order by r.deleted_at desc, r.request_id
                """,
            (row, index) -> new RecentDeckDeletion(
                row.getObject(REQUEST_ID, UUID.class),
                row.getString("first_id"),
                row.getString("first_title"),
                row.getInt("deck_count"),
                row.getLong(CARD_COUNT),
                row.getObject(UNDO_UNTIL, OffsetDateTime.class).toInstant()),
            owner,
            databaseTime(now));
    }

    @Override
    public List<RecoveryItem> deckDeletionItems(UUID owner, UUID requestId, Instant now, int offset, int limit) {
        return jdbc.query(
            """
                select d.id, d.title,
                    (select count(*) from cards c where c.deck_id = d.id and c.retired_at is null) as card_count
                from deck_deletions r join decks d on d.owner_id = r.owner_id and d.deletion_id = r.request_id
                where r.owner_id = ? and r.request_id = ? and r.undo_until > ?
                    and r.restored_at is null and r.purged_at is null
                order by d.id limit ? offset ?
                """,
            (row, _) -> new RecoveryItem(row.getString("id"), row.getString(TITLE), row.getLong(CARD_COUNT)),
            owner,
            requestId,
            databaseTime(now),
            limit,
            offset);
    }

    @Override
    public List<RecoveryItem> cardDeletionItems(
        UUID owner,
        long deckId,
        UUID requestId,
        Instant now,
        int offset,
        int limit) {
        return jdbc.query(
            """
                select c.id, c.question from card_deletions r
                join decks d on d.id = r.deck_id
                join cards c on c.deck_id = r.deck_id and c.deletion_id = r.request_id
                where d.owner_id = ? and d.deletion_id is null and r.deck_id = ? and r.request_id = ?
                    and r.undo_until > ? and r.restored_at is null and r.purged_at is null
                order by c.id limit ? offset ?
                """,
            (row, _) -> new RecoveryItem(row.getString("id"), row.getString("question"), null),
            owner,
            deckId,
            requestId,
            databaseTime(now),
            limit,
            offset);
    }

    private static DeckList toDeckList(ResultSet rows, Instant now) throws SQLException {
        var items = new ArrayList<Deck>();
        var deletions = new ArrayList<Deletion>();
        while (rows.next()) {
            if (rows.getObject(REQUEST_ID) == null) {
                items.add(toDeck(rows, 0));
            } else {
                deletions.add(toDeletion(rows));
            }
        }
        return new DeckList(List.copyOf(items), List.copyOf(deletions), now);
    }

    @Override
    public Optional<Deck> deck(UUID owner, long deckId) {
        return jdbc.query("""
            select d.id, d.title, d.archived,
                (select count(*) from cards where deck_id = d.id and retired_at is null) as card_count
            from decks d where d.owner_id = ? and d.id = ? and d.deletion_id is null
            """, JdbcDeckStore::toDeck, owner, deckId).stream().findFirst();
    }

    @Override
    public boolean ownsDeck(UUID owner, long deckId) {
        return Boolean.TRUE.equals(
            jdbc.queryForObject(
                "select exists (select 1 from decks where owner_id = ? and id = ? and deletion_id is null)",
                Boolean.class,
                owner,
                deckId));
    }

    @Override
    public Optional<Deck> renameDeck(UUID owner, long deckId, DeckTitle title, @Nullable String expectedTitle) {
        var saved = jdbc.query("""
            update decks d set title = ?, updated_at = clock_timestamp()
            where d.owner_id = ? and d.id = ? and d.deletion_id is null and (cast(? as text) is null or d.title = ?)
            returning d.id, d.title, d.archived,
                (select count(*) from cards where deck_id = d.id and retired_at is null) as card_count
            """, JdbcDeckStore::toDeck, title.value(), owner, deckId, expectedTitle, expectedTitle)
            .stream()
            .findFirst();
        if (saved.isEmpty() && expectedTitle != null && ownsDeck(owner, deckId)) {
            throw new DeckProblem(DeckProblem.Kind.STALE_DECK);
        }
        return saved;
    }

    @Override
    public Deletion hideDecks(
        UUID owner,
        UUID requestId,
        List<Long> ids,
        List<ActionTarget> targets,
        Instant now,
        Instant until) {
        String[] fingerprint = deletionFields(ids, targets);
        var previous = jdbc.query("""
            select r.request_id, pending.deck_ids, r.deleted_at, r.undo_until, r.restored_at is not null as restored,
                r.request_hash = sha256(array_send(?::text[])) as matches_request,
                case when r.undo_until > ? then pending.first_title end as first_title
            from deck_deletions r
            cross join lateral (
                select coalesce(array_agg(d.id order by d.id), '{}') as deck_ids,
                    (array_agg(d.title order by d.id))[1] as first_title
                from decks d where d.owner_id = r.owner_id and d.deletion_id = r.request_id
            ) pending
            where r.owner_id = ? and r.request_id = ?
            """, JdbcDeckStore::matchingDeletion, fingerprint, databaseTime(now), owner, requestId);
        if (!previous.isEmpty()) {
            return previous.getFirst();
        }
        var selection = selectionOf(owner, ids);
        if (targets.isEmpty()) {
            if (!ownsDeck(owner, ids.getFirst())) {
                throw new DeckProblem(DeckProblem.Kind.NOT_FOUND);
            }
        } else {
            requireMatchingSelection(owner, targets);
        }
        requireDeletionsLeft(owner, "deck.delete", ids.size(), now);
        var deletion = jdbc.queryForObject(
            """
                insert into deck_deletions(owner_id, request_id, deck_ids, request_hash, deleted_at, undo_until)
                values (?, ?, ?::bigint[], sha256(array_send(?::text[])), ?, ?)
                returning request_id, deck_ids, deleted_at, undo_until, false as restored, null::text as first_title
                """,
            (row, index) -> toDeletion(row),
            owner,
            requestId,
            ids.stream().sorted().toArray(Long[]::new),
            fingerprint,
            databaseTime(now),
            databaseTime(until));
        var hidden = named.query("""
            update decks set deletion_id = :request
            where owner_id = :owner and id in (:deckIds) and deletion_id is null
            returning id, title, archived
            """, selection.addValue(REQUEST, requestId), JdbcDeckStore::toTarget);
        requireDeletionSize(hidden.size(), ids.size());
        hidden.forEach(
            deck -> logAfterCommit(
                "deck.deletion_scheduled",
                "deck",
                Long.toString(deck.id()),
                owner,
                PRESENT,
                PENDING_DELETION));
        String firstTitle = hidden.stream().min(Comparator.comparingLong(ActionTarget::id)).orElseThrow().title();
        return new Deletion(
            requestId,
            deletion.deckIds(),
            deletion.deletedAt(),
            deletion.undoUntil(),
            false,
            firstTitle);
    }

    private static Deletion matchingDeletion(ResultSet row, int index) throws SQLException {
        if (!row.getBoolean(MATCHES_REQUEST)) {
            throw new DeckProblem(DeckProblem.Kind.CREATE_CONFLICT);
        }
        return toDeletion(row);
    }

    private static String[] deletionFields(List<Long> ids, List<ActionTarget> targets) {
        if (targets.isEmpty()) {
            return new String[] {Long.toString(ids.getFirst())};
        }
        return targets.stream()
            .sorted(Comparator.comparingLong(ActionTarget::id))
            .flatMap(
                deck -> java.util.stream.Stream
                    .of(Long.toString(deck.id()), deck.title(), Boolean.toString(deck.archived())))
            .toArray(String[]::new);
    }

    @Override
    public Restoration undoDeletion(UUID owner, UUID requestId, List<Long> selection, Instant now) {
        var receipt = jdbc.query("""
            select request_id, deck_ids, deleted_at, undo_until, restored_at is not null as restored,
                purged_at is not null as purged, null::text as first_title
            from deck_deletions where owner_id = ? and request_id = ?
            """, JdbcDeckStore::restorableDeletion, owner, requestId)
            .stream()
            .findFirst()
            .orElseThrow(() -> new DeckProblem(DeckProblem.Kind.NOT_FOUND));
        var ids = restoredSelection(receipt.deckIds().stream().map(Long::parseLong).toList(), selection);
        if (!receipt.restored()) {
            restoreDecks(owner, receipt, ids, now);
        }
        return new Restoration(named.query("""
            select d.id, d.title, d.archived,
                (select count(*) from cards where deck_id = d.id and retired_at is null) as card_count
            from decks d where d.owner_id = :owner and d.id in (:deckIds) and d.deletion_id is null order by d.id
            """, selectionOf(owner, ids), JdbcDeckStore::toDeck));
    }

    private static Deletion restorableDeletion(ResultSet row, int index) throws SQLException {
        if (row.getBoolean("purged")) {
            throw new DeckProblem(DeckProblem.Kind.UNDO_EXPIRED);
        }
        return toDeletion(row);
    }

    private void restoreDecks(UUID owner, Deletion receipt, List<Long> ids, Instant now) {
        if (!now.isBefore(receipt.undoUntil())) {
            throw new DeckProblem(DeckProblem.Kind.UNDO_EXPIRED);
        }
        var restored = named.queryForList("""
            update decks set deletion_id = null
            where owner_id = :owner and deletion_id = :request and id in (:deckIds) returning id
            """, selectionOf(owner, ids).addValue(REQUEST, receipt.requestId()), String.class);
        jdbc.update("""
            update deck_deletions r set restored_at = ?
            where r.owner_id = ? and r.request_id = ? and not exists (
                select 1 from decks d where d.owner_id = r.owner_id and d.deletion_id = r.request_id
            )
            """, databaseTime(now), owner, receipt.requestId());
        restored.forEach(id -> logAfterCommit("deck.deletion_undone", "deck", id, owner, PENDING_DELETION, PRESENT));
    }

    private static List<Long> restoredSelection(List<Long> batchIds, List<Long> selection) {
        if (!selection.isEmpty() && !new HashSet<>(batchIds).containsAll(selection)) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION);
        }
        return selection.isEmpty() ? batchIds : selection;
    }

    record ExpiredDeletion(UUID owner, UUID requestId, OffsetDateTime undoUntil) {
    }

    List<ExpiredDeletion> expiredDeletions(Instant now, @Nullable ExpiredDeletion after, int limit) {
        return jdbc.query(
            """
                select owner_id, request_id, undo_until from deck_deletions
                where undo_until <= ? and restored_at is null and purged_at is null
                    and (cast(? as timestamptz) is null or
                        (undo_until, owner_id, request_id) > (cast(? as timestamptz), cast(? as uuid), cast(? as uuid)))
                order by undo_until, owner_id, request_id limit ?
                """,
            (row, index) -> new ExpiredDeletion(
                row.getObject("owner_id", UUID.class),
                row.getObject(REQUEST_ID, UUID.class),
                row.getObject(UNDO_UNTIL, OffsetDateTime.class)),
            databaseTime(now),
            after == null ? null : after.undoUntil(),
            after == null ? null : after.undoUntil(),
            after == null ? null : after.owner(),
            after == null ? null : after.requestId(),
            limit);
    }

    void purgeDeletion(ExpiredDeletion deletion, Instant now) {
        UUID owner = deletion.owner();
        if (!tryLockOwner(owner)) {
            return;
        }
        int claimed = jdbc.update("""
            update deck_deletions set purged_at = ?
            where owner_id = ? and request_id = ? and undo_until <= ? and restored_at is null and purged_at is null
            """, databaseTime(now), owner, deletion.requestId(), databaseTime(now));
        if (claimed == 1) {
            var ids = jdbc.queryForList(
                "select id from decks where owner_id = ? and deletion_id = ?",
                Long.class,
                owner,
                deletion.requestId());
            if (!ids.isEmpty()) {
                var selection = selectionOf(owner, ids);
                aces.keepStudyHistory(owner, named.queryForList(SELECTED_CARDS, selection, Long.class));
                deleteOwnedDecks(owner, selection);
            }
        }
    }

    /** Counts restored items too, because deleting and undoing over and over is what the limit stops. */
    private void requireDeletionsLeft(UUID owner, String action, int items, Instant now) {
        var dayAgo = databaseTime(now.minus(1, ChronoUnit.DAYS));
        long used = jdbc.queryForObject("""
            select coalesce(sum(items), 0) from (
                select cardinality(r.card_ids) as items from decks d join card_deletions r on r.deck_id = d.id
                where d.owner_id = ? and r.deleted_at > ?
                union all
                select cardinality(deck_ids) from deck_deletions where owner_id = ? and deleted_at > ?
            ) recent
            """, Long.class, owner, dayAgo, owner, dayAgo);
        if (used + items > DeckService.MAX_DELETIONS_PER_DAY) {
            throw DeckProblem.limitReached(
                DeckProblem.Kind.DELETION_UNAVAILABLE,
                new DeckProblem.LimitRefusal(
                    "deletions",
                    action,
                    owner,
                    used,
                    items,
                    DeckService.MAX_DELETIONS_PER_DAY),
                0);
        }
    }

    private static void requireDeletionSize(int actual, int expected) {
        if (actual != expected) {
            throw new IllegalStateException("Deck deletion no longer matches its receipt");
        }
    }

    record ExpiredCardDeletion(long deckId, UUID owner, UUID requestId, OffsetDateTime undoUntil) {
    }

    List<ExpiredCardDeletion> expiredCardDeletions(Instant now, @Nullable ExpiredCardDeletion after, int limit) {
        return jdbc.query(
            """
                select r.deck_id, d.owner_id, r.request_id, r.undo_until
                from card_deletions r join decks d on d.id = r.deck_id
                where r.undo_until <= ? and r.restored_at is null and r.purged_at is null
                    and (cast(? as timestamptz) is null or
                        (r.undo_until, r.deck_id, r.request_id) > (cast(? as timestamptz), cast(? as bigint), cast(? as uuid)))
                order by r.undo_until, r.deck_id, r.request_id limit ?
                """,
            (row, index) -> new ExpiredCardDeletion(
                row.getLong(DECK_ID),
                row.getObject("owner_id", UUID.class),
                row.getObject(REQUEST_ID, UUID.class),
                row.getObject(UNDO_UNTIL, OffsetDateTime.class)),
            databaseTime(now),
            after == null ? null : after.undoUntil(),
            after == null ? null : after.undoUntil(),
            after == null ? null : after.deckId(),
            after == null ? null : after.requestId(),
            limit);
    }

    void purgeCardDeletion(ExpiredCardDeletion deletion, Instant now) {
        if (!tryLockOwner(deletion.owner())) {
            return;
        }
        int claimed = jdbc.update("""
            update card_deletions set purged_at = ?
            where deck_id = ? and request_id = ? and undo_until <= ? and restored_at is null and purged_at is null
            """, databaseTime(now), deletion.deckId(), deletion.requestId(), databaseTime(now));
        if (claimed == 1) {
            var ids = jdbc.queryForList(
                "select id from cards where deck_id = ? and deletion_id = ?",
                Long.class,
                deletion.deckId(),
                deletion.requestId());
            if (!ids.isEmpty()) {
                aces.keepStudyHistory(deletion.owner(), ids);
                deleteSelectedCards(deletion, ids);
            }
        }
    }

    private boolean tryLockOwner(UUID owner) {
        return !jdbc.queryForList("select id from users where id = ? for no key update skip locked", UUID.class, owner)
            .isEmpty();
    }

    private static Deletion toDeletion(ResultSet row) throws SQLException {
        return new Deletion(
            row.getObject(REQUEST_ID, UUID.class),
            readIds(row, "deck_ids"),
            row.getObject("deleted_at", OffsetDateTime.class).toInstant(),
            row.getObject(UNDO_UNTIL, OffsetDateTime.class).toInstant(),
            row.getBoolean("restored"),
            row.getString("first_title"));
    }

    private static List<String> readIds(ResultSet row, String column) throws SQLException {
        var ids = (Long[]) row.getArray(column).getArray();
        return Arrays.stream(ids).map(String::valueOf).toList();
    }

    private static OffsetDateTime databaseTime(Instant time) {
        return time.atOffset(ZoneOffset.UTC);
    }

    private MapSqlParameterSource requireMatchingSelection(UUID owner, List<ActionTarget> decks) {
        var selection = selectionOf(owner, decks.stream().map(ActionTarget::id).toList());
        var current = named.query("""
            select id, title, archived from decks
            where owner_id = :owner and id in (:deckIds) and deletion_id is null
            """, selection, JdbcDeckStore::toTarget);
        if (current.size() != decks.size()) {
            throw new DeckProblem(DeckProblem.Kind.NOT_FOUND);
        }
        if (!Set.copyOf(current).equals(Set.copyOf(decks))) {
            throw new DeckProblem(DeckProblem.Kind.STALE_DECK);
        }
        return selection;
    }

    private static ActionTarget toTarget(ResultSet row, int index) throws SQLException {
        return new ActionTarget(row.getLong("id"), row.getString(TITLE), row.getBoolean(ARCHIVED));
    }

    private static MapSqlParameterSource selectionOf(UUID owner, List<Long> deckIds) {
        return new MapSqlParameterSource(OWNER, owner).addValue("deckIds", deckIds);
    }

    @Override
    public Card addCard(UUID owner, long deckId, CardText text, @Nullable UUID requestId) {
        Card added = jdbc.queryForObject(
            """
                insert into cards(deck_id, position, question, answer, explanation, memory_hook, source, created_at,
                    updated_at, origin)
                values (?, (select coalesce(max(position) + 1, 0) from cards where deck_id = ?), ?, ?, ?, ?, ?,
                    clock_timestamp(), clock_timestamp(), 'TYPED')
                returning id, question, answer, explanation, memory_hook, source, content_version
                """,
            JdbcDeckStore::toCard,
            deckId,
            deckId,
            text.question(),
            text.answer(),
            text.explanation(),
            text.memoryHook(),
            text.source());
        recordCreation(owner, requestId, deckId, added.id(), creationFields(text));
        logAfterCommit("card.created", "card", added.id(), owner, ABSENT, PRESENT);
        return added;
    }

    @Override
    public CardImport importCards(
        UUID owner,
        long deckId,
        CardsToImport pasted,
        UUID requestId,
        InitialSchedule schedule) {
        List<CardText> cards = pasted.cards();
        var parameters = new MapSqlParameterSource().addValue(OWNER, owner)
            .addValue("deck", deckId)
            .addValue("questions", cards.stream().map(CardText::question).toArray(String[]::new))
            .addValue("answers", cards.stream().map(CardText::answer).toArray(String[]::new))
            .addValue("explanations", cards.stream().map(CardText::explanation).toArray(String[]::new))
            .addValue("memoryHooks", cards.stream().map(CardText::memoryHook).toArray(String[]::new))
            .addValue("sources", cards.stream().map(CardText::source).toArray(String[]::new))
            .addValue(REQUEST, requestId)
            .addValue("importFields", importFields(cards))
            .addValue("origin", pasted.origin().name())
            .addValue("schedulerId", schedule.schedulerId())
            .addValue("initialState", schedule.state());
        DeckGrowth growth = named.queryForObject("""
            with pasted as (
                select *
                from unnest(cast(:questions as text[]), cast(:answers as text[]), cast(:explanations as text[]),
                    cast(:memoryHooks as text[]), cast(:sources as text[]))
                    with ordinality as item(question, answer, explanation, memory_hook, source, place)
            ), deck_before as (
                select count(*) filter (where retired_at is null) as cards,
                    coalesce(max(position) + 1, 0) as next_position
                from cards where deck_id = :deck
            ), added as (
                insert into cards(deck_id, position, question, answer, explanation, memory_hook, source, created_at,
                    updated_at, origin)
                select :deck, deck_before.next_position + pasted.place - 1, pasted.question, pasted.answer,
                    pasted.explanation, pasted.memory_hook, pasted.source, clock_timestamp(), clock_timestamp(),
                    :origin
                from pasted cross join deck_before
                order by pasted.place
                returning id
            ), scheduled as (
                insert into schedules(user_id, card_id, scheduler_id, scheduler_state)
                select :owner, id, :schedulerId, cast(:initialState as jsonb) from added
                returning card_id
            ), receipt as (
                insert into deck_import_requests(owner_id, request_id, deck_id, request_hash, imported_cards)
                select :owner, :request, :deck, sha256(array_send(cast(:importFields as text[]))), count(*)
                from scheduled
                returning imported_cards
            )
            select (select cards from deck_before) as cards_before, imported_cards as imported from receipt
            """, parameters, (row, index) -> new DeckGrowth(row.getLong("cards_before"), row.getInt("imported")));
        logAfterCommit(
            "deck.cards_imported",
            "deck",
            Long.toString(deckId),
            owner,
            growth.cardsBefore(),
            growth.cardsBefore() + growth.imported());
        return new CardImport(Long.toString(deckId), growth.imported());
    }

    private record DeckGrowth(long cardsBefore, int imported) {
    }

    @Override
    public Optional<CardBatch> cardBatch(UUID owner, long deckId, CardQuery query) {
        return browser.deck(owner, deckId, query);
    }

    @Override
    public Optional<Card> card(UUID owner, long cardId) {
        return jdbc.query(OWNED_CARDS + " and c.id = ?", JdbcDeckStore::toCard, owner, cardId).stream().findFirst();
    }

    @Override
    public Card editCard(UUID owner, Card current, CardText text) {
        Card edited = jdbc.queryForObject(
            """
                update cards set question = ?, answer = ?, explanation = ?, memory_hook = ?, source = ?,
                    content_version = content_version + 1, updated_at = clock_timestamp()
                where id = ?
                returning id, question, answer, explanation, memory_hook, source, content_version
                """,
            JdbcDeckStore::toCard,
            text.question(),
            text.answer(),
            text.explanation(),
            text.memoryHook(),
            text.source(),
            Long.parseLong(current.id()));
        logAfterCommit("card.edited", "card", edited.id(), owner, current.contentVersion(), edited.contentVersion());
        return edited;
    }

    @Override
    public boolean hideCard(UUID owner, long cardId, Instant now, Instant until) {
        record Location(long deckId, int version) {
        }

        var locations = jdbc.query("""
            select c.deck_id, c.content_version from cards c join decks d on d.id = c.deck_id
            where d.owner_id = ? and c.id = ? and d.deletion_id is null and c.retired_at is null
            """, (row, index) -> new Location(row.getLong(DECK_ID), row.getInt(CONTENT_VERSION)), owner, cardId);
        if (locations.isEmpty()) {
            return false;
        }
        var current = locations.getFirst();
        hideCards(
            owner,
            current.deckId(),
            UUID.randomUUID(),
            List.of(new CardDeleteTarget(cardId, current.version())),
            now,
            until);
        return true;
    }

    private List<Long> requireMatchingCards(UUID owner, long deckId, List<CardDeleteTarget> targets) {
        var ids = targets.stream().map(CardDeleteTarget::id).toList();
        var current = currentCardTargets(owner, deckId, ids);
        if (current.size() != targets.size()) {
            throw new DeckProblem(DeckProblem.Kind.NOT_FOUND);
        }
        if (!Set.copyOf(current).equals(Set.copyOf(targets))) {
            throw new DeckProblem(DeckProblem.Kind.STALE_CARD);
        }
        return ids;
    }

    @Override
    public CardDeletion hideCards(
        UUID owner,
        long deckId,
        UUID requestId,
        List<CardDeleteTarget> targets,
        Instant now,
        Instant until) {
        if (!ownsDeck(owner, deckId)) {
            throw new DeckProblem(DeckProblem.Kind.NOT_FOUND);
        }
        String[] fingerprint = targets.stream()
            .sorted(Comparator.comparingLong(CardDeleteTarget::id))
            .map(target -> target.id() + ":" + target.contentVersion())
            .toArray(String[]::new);
        var previous = jdbc.query(
            """
                select r.deck_id, r.request_id, cardinality(r.card_ids) as card_count, r.deleted_at, r.undo_until,
                    r.restored_at is not null as restored, r.request_hash = sha256(array_send(?::text[])) as matches_request,
                    array(select c.id from cards c where c.deck_id = r.deck_id and c.id = any(r.card_ids)
                        and c.retired_at is null order by c.id) as restored_card_ids
                from card_deletions r where r.deck_id = ? and r.request_id = ?
                """,
            JdbcDeckStore::matchingCardDeletion,
            fingerprint,
            deckId,
            requestId);
        if (!previous.isEmpty()) {
            return previous.getFirst();
        }
        var ids = requireMatchingCards(owner, deckId, targets);
        requireDeletionsLeft(owner, "card.delete", ids.size(), now);
        var receipt = jdbc.queryForObject(
            """
                insert into card_deletions(deck_id, request_id, card_ids, request_hash, deleted_at, undo_until)
                values (?, ?, ?::bigint[], sha256(array_send(?::text[])), ?, ?)
                returning deck_id, request_id, cardinality(card_ids) as card_count, deleted_at, undo_until,
                    false as restored, array[]::bigint[] as restored_card_ids
                """,
            JdbcDeckStore::toCardDeletion,
            deckId,
            requestId,
            ids.stream().sorted().toArray(Long[]::new),
            fingerprint,
            databaseTime(now),
            databaseTime(until));
        int hidden = named.update(
            """
                update cards set deletion_id = :request, retired_at = :now
                where deck_id = :deckId and id in (:cardIds) and retired_at is null
                """,
            new MapSqlParameterSource(REQUEST, requestId).addValue("now", databaseTime(now))
                .addValue("deckId", deckId)
                .addValue(CARD_IDS, ids));
        requireDeletionSize(hidden, ids.size());
        logCardDeletion("card.deletion_scheduled", deckId, requestId, hidden, owner, PRESENT, PENDING_DELETION);
        return receipt;
    }

    @Override
    public Optional<CardDeletionStatus> cardDeletion(UUID owner, long deckId, UUID requestId) {
        return jdbc
            .query(
                """
                    select r.deck_id, r.request_id, cardinality(r.card_ids) as card_count, r.deleted_at, r.undo_until,
                        r.restored_at is not null as restored, r.purged_at is not null as purged, d.title,
                        array(select c.id from cards c where c.deck_id = r.deck_id and c.id = any(r.card_ids)
                            and c.retired_at is null order by c.id) as restored_card_ids
                    from card_deletions r join decks d on d.id = r.deck_id
                    where d.owner_id = ? and d.id = ? and d.deletion_id is null and r.request_id = ?
                    """,
                (row, index) -> new CardDeletionStatus(
                    toCardDeletion(row, index),
                    row.getString(TITLE),
                    row.getBoolean("purged")),
                owner,
                deckId,
                requestId)
            .stream()
            .findFirst();
    }

    private static CardDeletion matchingCardDeletion(ResultSet row, int index) throws SQLException {
        if (!row.getBoolean(MATCHES_REQUEST)) {
            throw new DeckProblem(DeckProblem.Kind.CREATE_CONFLICT);
        }
        return toCardDeletion(row, index);
    }

    private static CardDeletion toCardDeletion(ResultSet row, int index) throws SQLException {
        return new CardDeletion(
            row.getObject(REQUEST_ID, UUID.class),
            row.getString(DECK_ID),
            row.getInt(CARD_COUNT),
            row.getObject("deleted_at", OffsetDateTime.class).toInstant(),
            row.getObject(UNDO_UNTIL, OffsetDateTime.class).toInstant(),
            row.getBoolean("restored"),
            readIds(row, "restored_card_ids"));
    }

    @Override
    public List<RecentCardDeletion> recentlyDeletedCards(UUID owner, Instant now) {
        return jdbc.query(
            """
                select r.deck_id, r.request_id, d.title, pending.card_count, r.undo_until,
                    pending.first_id, first.question as first_question
                from decks d join card_deletions r on r.deck_id = d.id
                cross join lateral (
                    select count(*) as card_count, min(c.id) as first_id from cards c
                    where c.deck_id = d.id and c.deletion_id = r.request_id
                ) pending
                join cards first on first.id = pending.first_id
                where d.owner_id = ? and d.deletion_id is null and r.undo_until > ?
                    and r.restored_at is null and r.purged_at is null
                order by r.deleted_at desc, r.deck_id, r.request_id
                """,
            (row, index) -> new RecentCardDeletion(
                row.getObject(REQUEST_ID, UUID.class),
                row.getString(DECK_ID),
                row.getString(TITLE),
                row.getString("first_id"),
                row.getString("first_question"),
                row.getInt(CARD_COUNT),
                row.getObject(UNDO_UNTIL, OffsetDateTime.class).toInstant()),
            owner,
            databaseTime(now));
    }

    @Override
    public CardRestoration undoCardDeletion(
        UUID owner,
        long deckId,
        UUID requestId,
        List<Long> selection,
        Instant now) {
        var status = cardDeletion(owner, deckId, requestId)
            .orElseThrow(() -> new DeckProblem(DeckProblem.Kind.NOT_FOUND));
        var receipt = status.deletion();
        if (receipt.restored() && selection.isEmpty()) {
            return new CardRestoration(receipt.restoredCardIds().size(), status.deckTitle());
        }
        if (status.purged() || (!receipt.restored() && !now.isBefore(receipt.undoUntil()))) {
            throw new DeckProblem(DeckProblem.Kind.UNDO_EXPIRED);
        }
        var ids = restoredSelection(jdbc.queryForList("""
            select unnest(card_ids) from card_deletions where deck_id = ? and request_id = ?
            """, Long.class, deckId, requestId), selection);
        var parameters = new MapSqlParameterSource(CARD_IDS, ids).addValue(DECK_ID, deckId)
            .addValue(REQUEST, requestId);
        if (!receipt.restored()) {
            int restored = named.update("""
                update cards set deletion_id = null, retired_at = null
                where deck_id = :deck_id and deletion_id = :request and id in (:cardIds)
                """, parameters);
            jdbc.update("""
                update card_deletions r set restored_at = ?
                where r.deck_id = ? and r.request_id = ? and r.purged_at is null and not exists (
                    select 1 from cards c where c.deck_id = r.deck_id and c.deletion_id = r.request_id
                )
                """, databaseTime(now), deckId, requestId);
            if (restored > 0) {
                logCardDeletion("card.deletion_undone", deckId, requestId, restored, owner, PENDING_DELETION, PRESENT);
            }
        }
        int available = named.queryForObject("""
            select count(*) from cards where deck_id = :deck_id and id in (:cardIds) and retired_at is null
            """, parameters, Integer.class);
        return new CardRestoration(available, status.deckTitle());
    }

    @Override
    public CardDeletionState cardDeletionState(UUID owner, long deckId, List<CardDeleteTarget> targets) {
        var current = currentCardTargets(owner, deckId, targets.stream().map(CardDeleteTarget::id).toList());
        if (current.isEmpty()) {
            if (!ownsDeck(owner, deckId)) {
                throw new DeckProblem(DeckProblem.Kind.NOT_FOUND);
            }
            return CardDeletionState.DELETED;
        }
        return Set.copyOf(current).equals(Set.copyOf(targets))
            ? CardDeletionState.UNCHANGED
            : CardDeletionState.CHANGED;
    }

    private List<CardDeleteTarget> currentCardTargets(UUID owner, long deckId, List<Long> ids) {
        var parameters = new MapSqlParameterSource(OWNER, owner).addValue("deckId", deckId).addValue(CARD_IDS, ids);
        return named.query("""
            select c.id, c.content_version from cards c join decks d on d.id = c.deck_id
            where d.owner_id = :owner and d.id = :deckId and c.id in (:cardIds)
                and d.deletion_id is null and c.retired_at is null
            """, parameters, (row, index) -> new CardDeleteTarget(row.getLong("id"), row.getInt(CONTENT_VERSION)));
    }

    private void deleteSelectedCards(ExpiredCardDeletion deletion, List<Long> ids) {
        var parameters = new MapSqlParameterSource(CARD_IDS, ids);
        named.update("delete from review_logs where card_id in (:cardIds)", parameters);
        named.update("delete from schedules where card_id in (:cardIds)", parameters);
        int deleted = named.update("delete from cards where id in (:cardIds)", parameters);
        if (deleted > 0) {
            logCardDeletion(
                "card.deleted",
                deletion.deckId(),
                deletion.requestId(),
                deleted,
                deletion.owner(),
                PENDING_DELETION,
                ABSENT);
        }
    }

    /** Schedules and review logs refer to their card, so they are deleted before it. */
    private void deleteOwnedDecks(UUID owner, MapSqlParameterSource selection) {
        named.update("delete from review_logs where card_id in (" + SELECTED_CARDS + ")", selection);
        named.update("delete from schedules where card_id in (" + SELECTED_CARDS + ")", selection);
        named.update("delete from cards where deck_id in (" + SELECTED_DECKS + ")", selection);
        var removed = named.queryForList("""
            delete from decks where owner_id = :owner and id in (:deckIds) returning id
            """, selection, String.class);
        removed.forEach(id -> logAfterCommit("deck.deleted", "deck", id, owner, PENDING_DELETION, ABSENT));
    }

    private static void logCardDeletion(
        String eventName,
        long deckId,
        UUID requestId,
        int cardCount,
        UUID owner,
        String stateFrom,
        String stateTo) {
        logAfterCommit(
            eventName,
            "card_deletion",
            requestId.toString(),
            owner,
            stateFrom,
            stateTo,
            event -> event.addKeyValue("deck.id", Long.toString(deckId)).addKeyValue("card.count", cardCount));
    }

    private static void logAfterCommit(
        String eventName,
        String entityType,
        String entityId,
        UUID owner,
        Object stateFrom,
        Object stateTo) {
        logAfterCommit(eventName, entityType, entityId, owner, stateFrom, stateTo, UnaryOperator.identity());
    }

    private static void logAfterCommit(
        String eventName,
        String entityType,
        String entityId,
        UUID owner,
        Object stateFrom,
        Object stateTo,
        UnaryOperator<LoggingEventBuilder> details) {
        AfterCommit.log(() -> {
            var event = LOG.atInfo();
            // HTTP requests already carry operation.id in MDC; ECS rejects duplicate nested fields.
            if (MDC.get("operation.id") == null) {
                event.addKeyValue("operation.id", UUID.randomUUID());
            }
            event.addKeyValue("event.name", eventName)
                .addKeyValue("event.outcome", "success")
                .addKeyValue("entity.type", entityType)
                .addKeyValue("entity.id", entityId)
                .addKeyValue("actor.id", owner)
                .addKeyValue("state.from", stateFrom)
                .addKeyValue("state.to", stateTo);
            details.apply(event).log("Personal deck changed");
        });
    }

    static Deck toDeck(ResultSet row, int index) throws SQLException {
        return new Deck(row.getString("id"), row.getString(TITLE), row.getLong(CARD_COUNT), row.getBoolean(ARCHIVED));
    }

    static Card toCard(ResultSet row, int index) throws SQLException {
        return new Card(
            row.getString("id"),
            row.getString("question"),
            row.getString("answer"),
            row.getString("explanation"),
            row.getString("memory_hook"),
            row.getString("source"),
            row.getInt(CONTENT_VERSION));
    }
}
