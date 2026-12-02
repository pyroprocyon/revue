package com.revue.reviews.infrastructure.persistence;

import com.revue.reviews.application.DeckProblem;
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
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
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
    private static final String UNDO_UNTIL = "undo_until";
    private static final String OWNED_CARDS = """
        select c.id, c.question, c.answer, c.explanation, c.memory_hook, c.source, c.content_version
        from cards c join decks d on d.id = c.deck_id
        where d.owner_id = ? and d.deletion_id is null
        """;
    private static final String SELECTED_DECKS = "select id from decks where owner_id = :owner and id in (:deckIds)";
    private static final String SELECTED_CARDS = "select id from cards where deck_id in (" + SELECTED_DECKS + ")";
    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate named;
    private final JdbcCardBrowser browser;
    private final Clock clock;

    public JdbcDeckStore(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.named = new NamedParameterJdbcTemplate(jdbc);
        this.browser = new JdbcCardBrowser(jdbc, clock);
        this.clock = clock;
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
            select d.id, d.title, d.archived, (select count(*) from cards where deck_id = d.id) as card_count,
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
            on c.deck_id = r.parent_deck_id and c.deck_id = ? and c.id = r.created_id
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
        return new CardImport(row.getString("deck_id"), row.getInt("imported_cards"));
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

    private static final String OCCUPIED_DECKS = """
        d.owner_id = ? and (d.deletion_id is null or exists (
            select 1 from deck_deletions r
            where r.owner_id = d.owner_id and r.request_id = d.deletion_id and r.undo_until > ?
        ))
        """;

    @Override
    public long countDecks(UUID owner, Instant now) {
        return jdbc.queryForObject(
            "select count(*) from decks d where " + OCCUPIED_DECKS,
            Long.class,
            owner,
            databaseTime(now));
    }

    @Override
    public long countCards(UUID owner, Instant now) {
        return jdbc.queryForObject(
            "select count(*) from cards c join decks d on d.id = c.deck_id where " + OCCUPIED_DECKS,
            Long.class,
            owner,
            databaseTime(now));
    }

    @Override
    public List<ReservedCapacity> reservedCapacity(UUID owner, Instant now) {
        return jdbc.query(
            """
                select r.undo_until, count(distinct d.id) as decks, count(c.id) as cards
                from deck_deletions r
                join decks d on d.owner_id = r.owner_id and d.deletion_id = r.request_id
                left join cards c on c.deck_id = d.id
                where r.owner_id = ? and r.undo_until > ? and r.restored_at is null and r.purged_at is null
                group by r.request_id, r.undo_until
                order by r.undo_until
                """,
            (row, _) -> new ReservedCapacity(
                row.getObject(UNDO_UNTIL, OffsetDateTime.class).toInstant(),
                row.getLong("decks"),
                row.getLong("cards")),
            owner,
            databaseTime(now));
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
        return jdbc.query("""
            select d.id, d.title, d.archived, (select count(*) from cards where deck_id = d.id) as card_count,
                null::uuid as request_id, null::bigint[] as deck_ids, null::timestamptz as undo_until,
                false as restored, null::text as first_title
            from decks d where d.owner_id = ? and d.deletion_id is null
            union all
            select null, null, null, null, r.request_id, r.deck_ids, r.undo_until, false,
                (select title from decks d where d.id = r.deck_ids[1] and d.deletion_id = r.request_id)
            from deck_deletions r
            where r.owner_id = ? and r.undo_until > ? and r.restored_at is null and r.purged_at is null
            order by id, undo_until, request_id
            """, (ResultSetExtractor<DeckList>) rows -> toDeckList(rows, now), owner, owner, databaseTime(now));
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
            returning d.id, d.title, d.archived, (select count(*) from cards where deck_id = d.id) as card_count
            """, JdbcDeckStore::toDeck, title.value(), owner, deckId, expectedTitle, expectedTitle)
            .stream()
            .findFirst();
        if (saved.isEmpty() && expectedTitle != null && ownsDeck(owner, deckId)) {
            throw new DeckProblem(DeckProblem.Kind.STALE_DECK);
        }
        return saved;
    }

    @Override
    public Deletion hideDecks(UUID owner, UUID requestId, List<Long> ids, List<ActionTarget> targets, Instant until) {
        String[] fingerprint = deletionFields(ids, targets);
        var previous = jdbc.query("""
            select r.request_id, r.deck_ids, r.undo_until, r.restored_at is not null as restored,
                r.request_hash = sha256(array_send(?::text[])) as matches_request,
                (select title from decks d where d.id = r.deck_ids[1] and d.deletion_id = r.request_id
                    and r.undo_until > ?) as first_title
            from deck_deletions r where r.owner_id = ? and r.request_id = ?
            """, JdbcDeckStore::matchingDeletion, fingerprint, databaseTime(clock.instant()), owner, requestId);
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
        var deletion = jdbc.queryForObject(
            """
                insert into deck_deletions(owner_id, request_id, deck_ids, request_hash, undo_until)
                values (?, ?, ?::bigint[], sha256(array_send(?::text[])), ?)
                returning request_id, deck_ids, undo_until, false as restored, null::text as first_title
                """,
            (row, index) -> toDeletion(row),
            owner,
            requestId,
            ids.stream().sorted().toArray(Long[]::new),
            fingerprint,
            databaseTime(until));
        var hidden = named.query("""
            update decks set deletion_id = :request
            where owner_id = :owner and id in (:deckIds) and deletion_id is null
            returning id, title, archived
            """, selection.addValue("request", requestId), JdbcDeckStore::toTarget);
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
        return new Deletion(requestId, deletion.deckIds(), deletion.undoUntil(), false, firstTitle);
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
    public Restoration undoDeletion(UUID owner, UUID requestId, Instant now) {
        var receipt = jdbc.query("""
            select request_id, deck_ids, undo_until, restored_at is not null as restored,
                purged_at is not null as purged, null::text as first_title
            from deck_deletions where owner_id = ? and request_id = ?
            """, JdbcDeckStore::restorableDeletion, owner, requestId)
            .stream()
            .findFirst()
            .orElseThrow(() -> new DeckProblem(DeckProblem.Kind.NOT_FOUND));
        if (!receipt.restored()) {
            restoreDecks(owner, receipt, now);
        }
        return new Restoration(named.query("""
            select d.id, d.title, d.archived, (select count(*) from cards where deck_id = d.id) as card_count
            from decks d where d.owner_id = :owner and d.id in (:deckIds) and d.deletion_id is null order by d.id
            """, selectionOf(owner, receipt.deckIds().stream().map(Long::parseLong).toList()), JdbcDeckStore::toDeck));
    }

    private static Deletion restorableDeletion(ResultSet row, int index) throws SQLException {
        if (row.getBoolean("purged")) {
            throw new DeckProblem(DeckProblem.Kind.UNDO_EXPIRED);
        }
        return toDeletion(row);
    }

    private void restoreDecks(UUID owner, Deletion receipt, Instant now) {
        if (!now.isBefore(receipt.undoUntil())) {
            throw new DeckProblem(DeckProblem.Kind.UNDO_EXPIRED);
        }
        var restored = jdbc.queryForList("""
            update decks set deletion_id = null where owner_id = ? and deletion_id = ? returning id
            """, String.class, owner, receipt.requestId());
        requireDeletionSize(restored.size(), receipt.deckIds().size());
        jdbc.update(
            "update deck_deletions set restored_at = ? where owner_id = ? and request_id = ?",
            databaseTime(now),
            owner,
            receipt.requestId());
        restored.forEach(id -> logAfterCommit("deck.deletion_undone", "deck", id, owner, PENDING_DELETION, PRESENT));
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
        var locked = jdbc
            .queryForList("select id from users where id = ? for no key update skip locked", UUID.class, owner);
        if (locked.isEmpty()) {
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
                deleteOwnedDecks(owner, selectionOf(owner, ids));
            }
        }
    }

    private static void requireDeletionSize(int actual, int expected) {
        if (actual != expected) {
            throw new IllegalStateException("Deck deletion no longer matches its receipt");
        }
    }

    private static Deletion toDeletion(ResultSet row) throws SQLException {
        var ids = (Long[]) row.getArray("deck_ids").getArray();
        return new Deletion(
            row.getObject(REQUEST_ID, UUID.class),
            Arrays.stream(ids).map(String::valueOf).toList(),
            row.getObject(UNDO_UNTIL, OffsetDateTime.class).toInstant(),
            row.getBoolean("restored"),
            row.getString("first_title"));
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
        return new ActionTarget(row.getLong("id"), row.getString("title"), row.getBoolean(ARCHIVED));
    }

    private static MapSqlParameterSource selectionOf(UUID owner, List<Long> deckIds) {
        return new MapSqlParameterSource(OWNER, owner).addValue("deckIds", deckIds);
    }

    @Override
    public Card addCard(UUID owner, long deckId, CardText text, @Nullable UUID requestId) {
        Card added = jdbc.queryForObject(
            """
                insert into cards(deck_id, position, question, answer, explanation, memory_hook, source, created_at,
                    updated_at)
                values (?, (select coalesce(max(position) + 1, 0) from cards where deck_id = ?), ?, ?, ?, ?, ?,
                    clock_timestamp(), clock_timestamp())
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
        List<CardText> cards,
        UUID requestId,
        InitialSchedule schedule) {
        var parameters = new MapSqlParameterSource().addValue(OWNER, owner)
            .addValue("deck", deckId)
            .addValue("questions", cards.stream().map(CardText::question).toArray(String[]::new))
            .addValue("answers", cards.stream().map(CardText::answer).toArray(String[]::new))
            .addValue("explanations", cards.stream().map(CardText::explanation).toArray(String[]::new))
            .addValue("memoryHooks", cards.stream().map(CardText::memoryHook).toArray(String[]::new))
            .addValue("sources", cards.stream().map(CardText::source).toArray(String[]::new))
            .addValue("request", requestId)
            .addValue("importFields", importFields(cards))
            .addValue("schedulerId", schedule.schedulerId())
            .addValue("initialState", schedule.state());
        DeckGrowth growth = named.queryForObject("""
            with pasted as (
                select *
                from unnest(cast(:questions as text[]), cast(:answers as text[]), cast(:explanations as text[]),
                    cast(:memoryHooks as text[]), cast(:sources as text[]))
                    with ordinality as item(question, answer, explanation, memory_hook, source, place)
            ), deck_before as (
                select count(*) as cards, coalesce(max(position) + 1, 0) as next_position
                from cards where deck_id = :deck
            ), added as (
                insert into cards(deck_id, position, question, answer, explanation, memory_hook, source, created_at,
                    updated_at)
                select :deck, deck_before.next_position + pasted.place - 1, pasted.question, pasted.answer,
                    pasted.explanation, pasted.memory_hook, pasted.source, clock_timestamp(), clock_timestamp()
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
    public Optional<Card> editCard(UUID owner, long cardId, CardText text, @Nullable Integer expectedVersion) {
        Optional<Card> current = ownedCard(owner, cardId);
        if (current.isEmpty() || hasText(current.get(), text)) {
            return current;
        }
        if (!Objects.equals(expectedVersion, current.get().contentVersion())) {
            throw new DeckProblem(DeckProblem.Kind.STALE_CARD);
        }
        if (text.answer().length() > CardText.MAX_ANSWER && !text.answer().equals(current.get().answer())) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_TEXT);
        }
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
            cardId);
        logAfterCommit(
            "card.edited",
            "card",
            edited.id(),
            owner,
            current.get().contentVersion(),
            edited.contentVersion());
        return Optional.of(edited);
    }

    @Override
    public boolean deleteCard(UUID owner, long cardId) {
        boolean owned = Boolean.TRUE.equals(jdbc.queryForObject("""
            select exists (select 1 from cards c join decks d on d.id = c.deck_id where d.owner_id = ? and c.id = ?
                and d.deletion_id is null)
            """, Boolean.class, owner, cardId));
        if (!owned) {
            return false;
        }
        deleteSelectedCards(owner, List.of(cardId));
        return true;
    }

    @Override
    public void deleteCards(UUID owner, long deckId, List<CardDeleteTarget> targets) {
        var ids = targets.stream().map(CardDeleteTarget::id).toList();
        var current = currentCardTargets(owner, deckId, ids);
        if (current.size() != targets.size()) {
            throw new DeckProblem(DeckProblem.Kind.NOT_FOUND);
        }
        if (!Set.copyOf(current).equals(Set.copyOf(targets))) {
            throw new DeckProblem(DeckProblem.Kind.STALE_CARD);
        }
        deleteSelectedCards(owner, ids);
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
        var parameters = new MapSqlParameterSource(OWNER, owner).addValue("deckId", deckId).addValue("cardIds", ids);
        return named.query("""
            select c.id, c.content_version from cards c join decks d on d.id = c.deck_id
            where d.owner_id = :owner and d.id = :deckId and c.id in (:cardIds) and d.deletion_id is null
            """, parameters, (row, index) -> new CardDeleteTarget(row.getLong("id"), row.getInt("content_version")));
    }

    private void deleteSelectedCards(UUID owner, List<Long> ids) {
        var parameters = new MapSqlParameterSource("cardIds", ids);
        named.update("delete from review_logs where card_id in (:cardIds)", parameters);
        named.update("delete from schedules where card_id in (:cardIds)", parameters);
        var deleted = named
            .queryForList("delete from cards where id in (:cardIds) returning id", parameters, String.class);
        deleted.forEach(id -> logAfterCommit("card.deleted", "card", id, owner, PRESENT, ABSENT));
    }

    private Optional<Card> ownedCard(UUID owner, long cardId) {
        return jdbc.query(OWNED_CARDS + " and c.id = ?", JdbcDeckStore::toCard, owner, cardId).stream().findFirst();
    }

    private static boolean hasText(Card card, CardText text) {
        return card.question().equals(text.question())
            && card.answer().equals(text.answer())
            && Objects.equals(card.explanation(), text.explanation())
            && Objects.equals(card.memoryHook(), text.memoryHook())
            && Objects.equals(card.source(), text.source());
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

    private static void logAfterCommit(
        String eventName,
        String entityType,
        String entityId,
        UUID owner,
        Object stateFrom,
        Object stateTo) {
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
                .addKeyValue("state.to", stateTo)
                .log("Personal deck changed");
        });
    }

    private static Deck toDeck(ResultSet row, int index) throws SQLException {
        return new Deck(
            row.getString("id"),
            row.getString("title"),
            row.getLong("card_count"),
            row.getBoolean(ARCHIVED));
    }

    static Card toCard(ResultSet row, int index) throws SQLException {
        return new Card(
            row.getString("id"),
            row.getString("question"),
            row.getString("answer"),
            row.getString("explanation"),
            row.getString("memory_hook"),
            row.getString("source"),
            row.getInt("content_version"));
    }
}
