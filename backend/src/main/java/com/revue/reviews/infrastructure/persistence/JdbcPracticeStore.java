package com.revue.reviews.infrastructure.persistence;

import com.revue.reviews.application.DeckStore.Card;
import com.revue.reviews.application.PracticeStore;
import com.revue.reviews.domain.ReviewRating;
import java.sql.Types;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

/** PostgreSQL Focus Practice, scoped to one owner's active deck and cards. */
@Repository
public class JdbcPracticeStore implements PracticeStore {
    private static final String SUGGESTIONS = """
        select picked.id, picked.question, picked.answer, picked.explanation, picked.memory_hook, picked.source,
            picked.content_version, picked.rating
        from (
            select c.id, c.question, c.answer, c.explanation, c.memory_hook, c.source, c.content_version,
                latest.rating
            from decks d
            join cards c on c.deck_id = d.id and c.retired_at is null
            cross join lateral (
                select l.rating, l.reviewed_content_version, l.reviewed_at, l.id
                from review_logs l
                where l.user_id = :owner and l.card_id = c.id
                order by l.reviewed_at desc, l.id desc
                limit 1
            ) latest
            where d.owner_id = :owner and d.id = :deck and d.deletion_id is null
                and latest.reviewed_content_version = c.content_version
                and latest.rating in ('AGAIN', 'HARD')
            order by latest.reviewed_at desc, latest.id desc
            limit :limit
        ) picked
        order by picked.id
        """;
    private static final String CARD = """
        select c.id, c.question, c.answer, c.explanation, c.memory_hook, c.source, c.content_version
        from decks d
        join cards c on c.deck_id = d.id and c.retired_at is null
        where d.owner_id = :owner and d.id = :deck and d.deletion_id is null and c.id = :card
        """;
    private static final String LOG = """
        insert into practice_reveals(user_id, card_id, practiced_at, content_version, outcome, reveal_ms, answer_typed)
        select d.owner_id, c.id, :practicedAt, :contentVersion, :outcome, :revealMs, :answerTyped
        from decks d
        join cards c on c.deck_id = d.id and c.retired_at is null
        where d.owner_id = :owner and d.id = :deck and d.deletion_id is null and c.id = :card
        """;
    private final NamedParameterJdbcTemplate jdbc;

    public JdbcPracticeStore(JdbcTemplate jdbc) {
        this.jdbc = new NamedParameterJdbcTemplate(jdbc);
    }

    @Override
    public List<Suggestion> suggestions(UUID owner, long deckId, int limit) {
        var parameters = deckOf(owner, deckId).addValue("limit", limit);
        return jdbc.query(SUGGESTIONS, parameters, (row, index) -> {
            Card card = JdbcDeckStore.toCard(row, index);
            return new Suggestion(card, ReviewRating.valueOf(row.getString("rating")));
        });
    }

    @Override
    public Optional<Card> card(UUID owner, long deckId, long cardId) {
        var parameters = deckOf(owner, deckId).addValue("card", cardId);
        return jdbc.query(CARD, parameters, JdbcDeckStore::toCard).stream().findFirst();
    }

    @Override
    public long loggedBetween(UUID owner, Instant start, Instant end) {
        var parameters = new MapSqlParameterSource("owner", owner).addValue("start", start.atOffset(ZoneOffset.UTC))
            .addValue("end", end.atOffset(ZoneOffset.UTC));
        return jdbc.queryForObject("""
            select count(*) from practice_reveals
            where user_id = :owner and practiced_at >= :start and practiced_at < :end
            """, parameters, Long.class);
    }

    @Override
    public boolean log(UUID owner, long deckId, long cardId, LogEntry entry) {
        var parameters = deckOf(owner, deckId).addValue("card", cardId)
            .addValue("practicedAt", entry.practicedAt().atOffset(ZoneOffset.UTC))
            .addValue("contentVersion", entry.contentVersion())
            .addValue("outcome", entry.outcome().name())
            .addValue("revealMs", entry.revealMs(), Types.INTEGER)
            .addValue("answerTyped", entry.answerTyped(), Types.BOOLEAN);
        return jdbc.update(LOG, parameters) == 1;
    }

    private static MapSqlParameterSource deckOf(UUID owner, long deckId) {
        return new MapSqlParameterSource().addValue("owner", owner).addValue("deck", deckId);
    }
}
