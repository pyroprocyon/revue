package com.revue.reviews.infrastructure.persistence;

import com.revue.reviews.application.DeckLinkStore;
import com.revue.reviews.domain.ExamType;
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

/** Every statement names the owner, so a learner can reach only their own decks' links. */
@Repository
class JdbcDeckLinkStore implements DeckLinkStore {
    private static final Logger LOG = LoggerFactory.getLogger(JdbcDeckLinkStore.class);
    private static final String OWNER = "owner";
    private final JdbcClient jdbc;

    JdbcDeckLinkStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public Optional<Link> link(UUID owner, long deckId, LocalDate today) {
        return jdbc.sql("""
            select l.code, coalesce(l.turned_on and l.taken_down_at is null, false) as is_on,
                l.taken_down_at is not null as taken_down, coalesce(l.shows_test, true) as shows_test,
                next_test.exam_date, next_test.exam_type
            from decks d left join deck_links l on l.deck_id = d.id
            left join lateral (
                select e.exam_date, e.exam_type from exam_date_collections covered
                join exam_dates e on e.user_id = covered.user_id and e.id = covered.exam_id
                where covered.deck_id = d.id and e.exam_date >= :today
                order by
            """ + JdbcReviewStore.EXAM_ORDER + """
             limit 1
            ) next_test on true
            where d.owner_id = :owner and d.id = :deck and d.deletion_id is null
            """)
            .param("today", today)
            .param(OWNER, owner)
            .param("deck", deckId)
            .query(JdbcDeckLinkStore::toLink)
            .optional();
    }

    private static Link toLink(ResultSet row, int index) throws SQLException {
        return new Link(
            row.getString("code"),
            row.getBoolean("is_on"),
            row.getBoolean("taken_down"),
            row.getBoolean("shows_test"),
            nextTest(row));
    }

    private static @Nullable NextTest nextTest(ResultSet row) throws SQLException {
        LocalDate date = row.getObject("exam_date", LocalDate.class);
        return date == null ? null : new NextTest(date, ExamType.valueOf(row.getString("exam_type")));
    }

    @Override
    public void save(UUID owner, long deckId, String newCode, Link before, boolean on, boolean showsTest) {
        jdbc.sql("""
            insert into deck_links (deck_id, code, turned_on, shows_test, created_at, updated_at)
            select d.id, :code, :on, :showsTest, now(), now() from decks d where d.owner_id = :owner and d.id = :deck
            on conflict (deck_id) do update
            set turned_on = excluded.turned_on, shows_test = excluded.shows_test, updated_at = excluded.updated_at
            """)
            .param("code", newCode)
            .param("on", on)
            .param("showsTest", showsTest)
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
                .addKeyValue("state.from", state(before.on(), before.showsTest()))
                .addKeyValue("state.to", state(on, showsTest))
                .log("Deck link changed"));
    }

    private static String state(boolean on, boolean showsTest) {
        if (!on) {
            return "off";
        }
        return showsTest ? "on" : "on_without_test";
    }

    @Override
    public Optional<Long> ownDeck(UUID owner, String code) {
        return jdbc.sql("""
            select d.id from deck_links l join decks d on d.id = l.deck_id
            where l.code = :code and d.owner_id = :owner and d.deletion_id is null
            """).param("code", code).param(OWNER, owner).query(Long.class).optional();
    }
}
