package com.revue.reviews.infrastructure.persistence;

import com.revue.reviews.application.DeckLinkStore;
import com.revue.reviews.application.DeckStore;
import com.revue.reviews.domain.ExamType;
import com.revue.reviews.domain.SharedDeckName;
import com.revue.shared.infrastructure.AfterCommit;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Reaches another learner's deck only through {@code open_deck_links}, which lists the links that are on. */
@Repository
class JdbcDeckLinkStore implements DeckLinkStore {
    private static final Logger LOG = LoggerFactory.getLogger(JdbcDeckLinkStore.class);
    private static final String OWNER = "owner";
    private static final String CODE = "code";
    private final JdbcClient jdbc;

    JdbcDeckLinkStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public Optional<Link> link(UUID owner, long deckId, LocalDate today, int keptOffDecksThatEndSharing) {
        return jdbc
            .sql(
                """
                    select d.title, l.code, coalesce(l.turned_on, false) as turned_on, coalesce(l.shows_test, true) as shows_test,
                        case
                            when l.taken_down_at is not null then 'KEPT_OFF'
                            when exists (select 1 from kept_off_links k where k.deck_id = d.id) then 'ORIGINAL_KEPT_OFF'
                            when l.paused_at is not null then 'BEING_CHECKED'
                            when l.turned_on then null
                            when (select count(*) from kept_off_decks k where k.owner_id = d.owner_id) >= :most
                                then 'SHARING_ENDED'
                        end as blocked,
                        (select count(*) from deck_reports r where r.deck_id = d.id and r.reason = 'WRONG_ANSWERS'
                            and r.deck_version = (select deck_version(d.id))) as wrong_answer_reports,
                        next_test.exam_date, next_test.exam_type
                    from decks d left join deck_links l on l.deck_id = d.id
                    left join lateral (
                        select e.exam_date, e.exam_type from exam_date_collections covered
                        join exam_dates e on e.user_id = covered.user_id and e.id = covered.exam_id
                        where covered.deck_id = d.id and e.exam_date >= :today
                        order by
                    """
                    + JdbcReviewStore.EXAM_ORDER + """
                         limit 1
                        ) next_test on true
                        where d.owner_id = :owner and d.id = :deck and d.deletion_id is null
                        """)
            .param("today", today)
            .param("most", keptOffDecksThatEndSharing)
            .param(OWNER, owner)
            .param("deck", deckId)
            .query(JdbcDeckLinkStore::toLink)
            .optional();
    }

    private static Link toLink(ResultSet row, int index) throws SQLException {
        String blocked = row.getString("blocked");
        return new Link(
            row.getString(CODE),
            row.getBoolean("turned_on") && blocked == null,
            blocked == null ? null : Block.valueOf(blocked),
            SharedDeckName.blockedWord(row.getString("title")).orElse(null),
            row.getBoolean("shows_test"),
            nextTest(row),
            row.getLong("wrong_answer_reports"));
    }

    @Override
    public boolean isTurnedOn(UUID owner, long deckId) {
        return jdbc.sql("""
            select exists (
                select 1 from deck_links l join decks d on d.id = l.deck_id
                where d.owner_id = :owner and l.deck_id = :deck and l.turned_on
            )
            """).param(OWNER, owner).param("deck", deckId).query(Boolean.class).single();
    }

    private static @Nullable NextTest nextTest(ResultSet row) throws SQLException {
        LocalDate date = row.getObject("exam_date", LocalDate.class);
        return date == null ? null : new NextTest(date, ExamType.valueOf(row.getString("exam_type")));
    }

    @Override
    public void save(UUID owner, long deckId, String newCode, Switches before, Switches after) {
        jdbc.sql("""
            insert into deck_links (deck_id, code, turned_on, shows_test, created_at, updated_at)
            select d.id, :code, :on, :showsTest, now(), now() from decks d where d.owner_id = :owner and d.id = :deck
            on conflict (deck_id) do update
            set turned_on = excluded.turned_on, shows_test = excluded.shows_test, updated_at = excluded.updated_at
            """)
            .param(CODE, newCode)
            .param("on", after.on())
            .param("showsTest", after.showsTest())
            .param(OWNER, owner)
            .param("deck", deckId)
            .update();
        AfterCommit.log(
            () -> LOG.atInfo()
                .addKeyValue("event.name", "deck.link_changed")
                .addKeyValue("event.outcome", "success")
                .addKeyValue("entity.type", "deck")
                .addKeyValue("entity.id", Long.toString(deckId))
                .addKeyValue("actor.id", owner)
                .addKeyValue("state.from", state(before))
                .addKeyValue("state.to", state(after))
                .log("Deck link changed"));
    }

    private static String state(Switches switches) {
        if (!switches.on()) {
            return "off";
        }
        return switches.showsTest() ? "on" : "on_without_test";
    }

    @Override
    public Visit visit(UUID learner, String code) {
        return jdbc.sql("""
            select max(d.id) filter (where d.id = l.deck_id) as own_deck,
                max(d.id) filter (where d.copied_deck_id = l.deck_id) as copy
            from deck_links l join decks d on d.owner_id = :owner and l.deck_id in (d.id, d.copied_deck_id)
            where l.code = :code and d.deletion_id is null
            """)
            .param(CODE, code)
            .param(OWNER, learner)
            .query((row, _) -> new Visit(row.getObject("own_deck", Long.class), row.getObject("copy", Long.class)))
            .single();
    }

    @Override
    public Optional<SharedDeck> sharedDeck(String code) {
        jdbc.sql("""
            select d.id from decks d join deck_links l on l.deck_id = d.id where l.code = :code for share of d
            """).param(CODE, code).query(Long.class).optional();
        return jdbc.sql("""
            select l.deck_id, count(c.id) as cards, coalesce(sum(octet_length(c.question) + octet_length(c.answer)
                + coalesce(octet_length(c.explanation), 0) + coalesce(octet_length(c.memory_hook), 0)), 0) as text_bytes
            from open_deck_links l left join cards c on c.deck_id = l.deck_id and c.retired_at is null
            where l.code = :code
            group by l.deck_id
            """)
            .param(CODE, code)
            .query(
                (row, _) -> new SharedDeck(
                    row.getLong("deck_id"),
                    new DeckStore.Storage(1, row.getLong("cards"), row.getLong("text_bytes"))))
            .optional();
    }

    @Override
    public Optional<DeckStore.Deck> saveCopy(UUID learner, long sharedDeck) {
        // While a copied card's text is unchanged, a copy of it points to the first original.
        var saved = jdbc.sql("""
            with new_deck as (
                insert into decks(owner_id, title, copied_deck_id, original_deck_id, created_at, updated_at)
                select :owner, l.title, l.deck_id, coalesce(shared.original_deck_id, shared.id), clock_timestamp(),
                    clock_timestamp()
                from open_deck_links l join decks shared on shared.id = l.deck_id where l.deck_id = :shared
                returning id, title, archived
            ), originals as (
                select c.*, c.origin = 'COPIED' and c.content_version = 1 as unchanged_copy
                from cards c where c.deck_id = :shared and c.retired_at is null
            ), new_cards as (
                insert into cards(deck_id, position, question, answer, explanation, memory_hook, created_at, updated_at,
                    origin, copied_card_id, copied_version)
                select new_deck.id, row_number() over (order by c.id) - 1, c.question, c.answer, c.explanation,
                    c.memory_hook, clock_timestamp(), clock_timestamp(), 'COPIED',
                    case when c.unchanged_copy then c.copied_card_id else c.id end,
                    case when c.unchanged_copy then c.copied_version else c.content_version end
                from new_deck cross join originals c
                order by c.id
                returning id
            )
            select id, title, archived, (select count(*) from new_cards) as card_count from new_deck
            """).param(OWNER, learner).param("shared", sharedDeck).query(JdbcDeckStore::toDeck).optional();
        saved.ifPresent(
            deck -> AfterCommit.log(
                () -> LOG.atInfo()
                    .addKeyValue("event.name", "deck.copy_saved")
                    .addKeyValue("event.outcome", "success")
                    .addKeyValue("entity.type", "deck")
                    .addKeyValue("entity.id", deck.id())
                    .addKeyValue("actor.id", learner)
                    .addKeyValue("card.count", deck.cardCount())
                    .addKeyValue("state.from", "absent")
                    .addKeyValue("state.to", "present")
                    .log("Copy of a shared deck saved")));
        return saved;
    }
}
