package com.revue.reviews.infrastructure.persistence;

import com.revue.reviews.application.AceStore;
import com.revue.reviews.domain.AceMilestones;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.SortedMap;
import java.util.TreeMap;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Works out Aces from the review logs, and keeps the milestones and study days that erasing cards would lose. */
@Repository
public class JdbcAceStore implements AceStore {
    private static final String REVIEWED_CARDS = """
        with reviewed as (
            select card_id, min(local_review_date) filter (where next_review_date - local_review_date >= ?) as ace_since
            from review_logs where user_id = ? group by card_id
        )
        select reviewed.ace_since, count(*) as cards,
            count(*) filter (where c.deletion_id is null and d.deletion_id is null) as cards_not_deleted
        from reviewed join cards c on c.id = reviewed.card_id left join decks d on d.id = c.deck_id
        group by reviewed.ace_since
        """;
    /**
     * An edited card starts again, because the learner missed other words. The best Joker had many misses and a long
     * gap, and hasn't been missed since.
     */
    private static final String MEMORIES = """
        with history as (
            select l.card_id, l.local_review_date as day, l.rating <> 'AGAIN' as remembered,
                l.local_review_date - lag(l.local_review_date) over so_far as gap,
                count(*) filter (where l.rating = 'AGAIN') over so_far as misses,
                count(*) filter (where l.rating = 'AGAIN') over all_reviews as all_misses,
                c.retired_at is null and c.content_version = l.reviewed_content_version as is_current
            from review_logs l join cards c on c.id = l.card_id left join decks d on d.id = c.deck_id
            where l.user_id = ? and c.deletion_id is null and d.deletion_id is null
            window all_reviews as (partition by l.card_id, l.reviewed_content_version),
                so_far as (all_reviews order by l.local_review_date, l.id)
        ), still_known as (
            select card_id, misses, day, gap from history
            where remembered and gap > 0 and misses = all_misses and is_current
        ), longest as (
            select card_id, gap from still_known where ? order by gap desc, day desc, card_id limit 1
        ), joker as (
            select card_id, misses, day, gap from still_known where misses > 0
            order by card_id = (select card_id from longest), misses * gap desc, day desc, card_id limit 1
        )
        select caught.jokers_caught, joker.misses, joker.day, joker.gap, joker_card.question as joker_question,
            longest.gap as longest_gap, longest_card.question as longest_question
        from (
            select count(distinct card_id) as jokers_caught from history where remembered and misses > 0 and gap > 0
        ) caught
            left join joker on true left join cards joker_card on joker_card.id = joker.card_id
            left join longest on longest.card_id is distinct from joker.card_id
            left join cards longest_card on longest_card.id = longest.card_id
        """;
    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate named;

    public JdbcAceStore(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
        this.named = new NamedParameterJdbcTemplate(jdbc);
    }

    @Override
    public ReviewedCards reviewedCards(UUID learner) {
        return jdbc.query(REVIEWED_CARDS, JdbcAceStore::toReviewedCards, AceMilestones.MIN_INTERVAL_DAYS, learner);
    }

    private static ReviewedCards toReviewedCards(ResultSet rows) throws SQLException {
        int aces = 0;
        int started = 0;
        var newAcesByDay = new TreeMap<LocalDate, Integer>();
        while (rows.next()) {
            var aceSince = rows.getObject("ace_since", LocalDate.class);
            int cardsNotDeleted = rows.getInt("cards_not_deleted");
            started += cardsNotDeleted;
            if (aceSince != null) {
                aces += cardsNotDeleted;
                newAcesByDay.put(aceSince, rows.getInt("cards"));
            }
        }
        return new ReviewedCards(aces, started, newAcesByDay);
    }

    @Override
    public Memories memories(UUID learner, boolean withLongest) {
        return jdbc.queryForObject(MEMORIES, (row, _) -> {
            var jokerQuestion = row.getString("joker_question");
            var joker = jokerQuestion == null
                ? null
                : new Joker(
                    jokerQuestion,
                    row.getInt("misses"),
                    row.getObject("day", LocalDate.class),
                    row.getInt("gap"));
            var longestQuestion = row.getString("longest_question");
            var longest = longestQuestion == null
                ? null
                : new LongestMemory(longestQuestion, row.getInt("longest_gap"));
            return new Memories(row.getInt("jokers_caught"), joker, longest);
        }, learner, withLongest);
    }

    @Override
    public StudyDays studyDays(UUID learner, Instant now) {
        var parameters = Map.of("learner", learner, JdbcReviewStore.NOW_PARAMETER, now.atOffset(ZoneOffset.UTC));
        return named.queryForObject(
            "select (" + JdbcReviewStore.DAYS_STUDIED + ") as days, min(day) as first_day from ("
                + JdbcReviewStore.STUDIED_DAYS + ") studied_days",
            parameters,
            (row, _) -> new StudyDays(row.getInt("days"), row.getObject("first_day", LocalDate.class)));
    }

    @Override
    public SortedMap<Integer, LocalDate> keptMilestones(UUID learner) {
        var kept = new TreeMap<Integer, LocalDate>();
        jdbc.query("select aces, reached_on from ace_milestones where user_id = ?", row -> {
            kept.put(row.getInt("aces"), row.getObject("reached_on", LocalDate.class));
        }, learner);
        return kept;
    }

    /** Runs before cards are erased, because their review logs hold the study days and when milestones were reached. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void keepStudyHistory(UUID learner) {
        var reached = AceMilestones.reached(reviewedCards(learner).newAcesByDay());
        jdbc.batchUpdate(
            """
                insert into ace_milestones(user_id, aces, reached_on) values (?, ?, ?) on conflict (user_id, aces) do nothing
                """,
            reached.entrySet().stream().map(day -> new Object[] {learner, day.getKey(), day.getValue()}).toList());
        jdbc.update("""
            insert into kept_study_days(user_id, day)
            select distinct user_id, local_review_date from review_logs where user_id = ?
            on conflict (user_id, day) do nothing
            """, learner);
    }
}
