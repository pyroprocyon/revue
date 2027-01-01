package com.revue.reviews.infrastructure.persistence;

import com.revue.reviews.application.AceStore;
import com.revue.reviews.domain.AceMilestones;
import com.revue.reviews.domain.MemoryHistory;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.SortedMap;
import java.util.TreeMap;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Works out Aces from the review logs, and keeps the counts and study days that erasing cards would lose. */
@Repository
public class JdbcAceStore implements AceStore {
    private static final String LEARNER_PARAMETER = "learner";
    private static final String ACE_INTERVAL_PARAMETER = "aceInterval";
    private static final String STARTED_CARDS = """
        with started_cards as (
            select card_id, min(local_review_date) as started_on,
                min(local_review_date) filter (where next_review_date - local_review_date >= :aceInterval) as ace_since
            from review_logs where user_id = :learner
        """;
    private static final String CARD_COUNTS = """
            group by card_id
        ), card_counts as (
            select day, sum(started) as started, sum(aces) as aces
            from started_cards cross join lateral (
                values (started_on, 1, 0), (ace_since, 0, 1)
            ) as counted(day, started, aces)
            where day is not null group by day
        )
        """;
    private static final String CARD_HISTORY = STARTED_CARDS + CARD_COUNTS + """
        select day, sum(started) as started, sum(aces) as aces
        from (
            select day, started, aces from card_counts
            union all
            select day, started, aces from kept_card_counts where user_id = :learner
        ) present_and_erased
        group by day
        """;
    private static final String RATINGS = """
        select local_review_date as day, count(*) as ratings,
            count(*) filter (where rating in ('GOOD', 'EASY')) as good_or_easy
        from review_logs where user_id = :learner
        """;
    // OFFSET 0 reads the learner's ratings in one go. Without it PostgreSQL looked up each card's ratings on its own,
    // which took twice as long for 5,000 cards and four years of ratings.
    private static final String RATINGS_OF_STUDIED_CARDS = JdbcReviewStore.CARDS_IN_STUDY + """
        select local_review_date as day, next_review_date as next_review, count(*) as ratings,
            count(*) filter (where rating = 'AGAIN') as missed,
            count(*) filter (where expected_schedule_version = 0) as first_ratings,
            count(*) filter (where expected_schedule_version = 0 and rating = 'AGAIN') as first_missed
        from (
            select * from review_logs where user_id = :learner and local_review_date <= :today offset 0
        ) learner_ratings
        where card_id in (select id from study where retired_at is null)
        group by local_review_date, next_review_date
        """;
    private static final String OF_ERASED_CARDS = " and card_id = any(:erasedCards)";
    private static final String KEEP_DAILY_COUNTS = STARTED_CARDS + OF_ERASED_CARDS + CARD_COUNTS + """
        , rating_counts as (
        """ + RATINGS + OF_ERASED_CARDS + """
            group by local_review_date
        )
        insert into kept_card_counts(user_id, day, started, aces, ratings, good_or_easy)
        select :learner, day, coalesce(started, 0), coalesce(aces, 0), ratings, good_or_easy
        from rating_counts left join card_counts using (day)
        on conflict (user_id, day) do update set
            started = kept_card_counts.started + excluded.started,
            aces = kept_card_counts.aces + excluded.aces,
            ratings = kept_card_counts.ratings + excluded.ratings,
            good_or_easy = kept_card_counts.good_or_easy + excluded.good_or_easy
        """;
    /**
     * An edited card starts again, because the learner missed other words. The best Joker had many misses and a long
     * gap, and hasn't been missed since. {@code longest_gap} holds the days and the day it ended, so the greatest one
     * is the longest, then the latest.
     */
    private static final String MEMORIES = """
        with history as (
            select card_id, reviewed_content_version as version, local_review_date as day,
                rating <> 'AGAIN' as remembered,
                local_review_date - lag(local_review_date) over so_far as gap,
                count(*) filter (where rating = 'AGAIN') over so_far as misses,
                count(*) filter (where rating = 'AGAIN') over all_reviews as all_misses
            from review_logs where user_id = ?
            window all_reviews as (partition by card_id, reviewed_content_version),
                so_far as (all_reviews order by local_review_date, id)
        ), remembered_cards as (
            select card_id, version, all_misses, bool_or(misses > 0) as caught,
                max(array[gap, day - date 'epoch']) filter (where misses = all_misses) as longest_gap
            from history where remembered and gap > 0 group by card_id, version, all_misses
        ), present_cards as (
            select r.card_id, r.all_misses as misses, r.caught, r.longest_gap[1] as gap,
                date 'epoch' + r.longest_gap[2] as day,
                c.retired_at is null and c.content_version = r.version as is_current
            from remembered_cards r join cards c on c.id = r.card_id left join decks d on d.id = c.deck_id
            where c.deletion_id is null and d.deletion_id is null
        ), missed_cards as (
            select count(*) as cards_missed
            from (select distinct card_id from review_logs where user_id = ? and rating = 'AGAIN') missed
                join cards c on c.id = missed.card_id left join decks d on d.id = c.deck_id
            where c.deletion_id is null and d.deletion_id is null
        ), still_known as (
            select card_id, misses, day, gap from present_cards where is_current and gap is not null
        ), longest as (
            select card_id, gap from still_known where ? order by gap desc, day desc, card_id limit 1
        ), joker as (
            select card_id, misses, day, gap from still_known where misses > 0
            order by card_id = (select card_id from longest), misses * gap desc, day desc, card_id limit 1
        )
        select cards_missed, turned.jokers_caught, joker.misses, joker.day, joker.gap, joker_card.question as joker_question,
            longest.gap as longest_gap, longest_card.question as longest_question
        from missed_cards
            cross join (select count(distinct card_id) filter (where caught) as jokers_caught from present_cards) turned
            left join joker on true left join cards joker_card on joker_card.id = joker.card_id
            left join longest on longest.card_id is distinct from joker.card_id
            left join cards longest_card on longest_card.id = longest.card_id
        """;
    private static final String CARDS_RESTING = """
        select count(*)
        from (
            select c.id from decks d
            cross join lateral (select id, retired_at from cards where deck_id = d.id offset 0) c
            where d.owner_id = :learner and d.deletion_id is null and c.retired_at is null
            union all
            select c.id from saved_sets saved
            cross join lateral (select id, retired_at from cards where set_id = saved.set_id offset 0) c
            where saved.user_id = :learner and c.retired_at is null
        ) reviewable
        join schedules s on s.user_id = :learner and s.card_id = reviewable.id
        where s.next_review_date >= :day
        """;
    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate named;

    public JdbcAceStore(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
        this.named = new NamedParameterJdbcTemplate(jdbc);
    }

    @Override
    public CardHistory cardHistory(UUID learner) {
        return named.query(CARD_HISTORY, cardCounting(learner), JdbcAceStore::toCardHistory);
    }

    private static MapSqlParameterSource cardCounting(UUID learner) {
        return new MapSqlParameterSource(LEARNER_PARAMETER, learner)
            .addValue(ACE_INTERVAL_PARAMETER, AceMilestones.MIN_INTERVAL_DAYS);
    }

    private static CardHistory toCardHistory(ResultSet rows) throws SQLException {
        var newCardsByDay = new TreeMap<LocalDate, Integer>();
        var newAcesByDay = new TreeMap<LocalDate, Integer>();
        while (rows.next()) {
            var day = rows.getObject("day", LocalDate.class);
            newCardsByDay.put(day, rows.getInt("started"));
            newAcesByDay.put(day, rows.getInt("aces"));
        }
        return new CardHistory(newCardsByDay, newAcesByDay);
    }

    @Override
    public List<MemoryHistory.Ratings> ratingsOfStudiedCards(UUID learner, LocalDate today) {
        return named.query(
            RATINGS_OF_STUDIED_CARDS,
            Map.of(LEARNER_PARAMETER, learner, "today", today),
            (row, _) -> new MemoryHistory.Ratings(
                row.getObject("day", LocalDate.class),
                row.getObject("next_review", LocalDate.class),
                row.getInt("ratings"),
                row.getInt("missed"),
                row.getInt("first_ratings"),
                row.getInt("first_missed")));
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
            return new Memories(row.getInt("cards_missed"), row.getInt("jokers_caught"), joker, longest);
        }, learner, learner, withLongest);
    }

    @Override
    public int cardsRestingUntil(UUID learner, LocalDate day) {
        return named.queryForObject(CARDS_RESTING, Map.of(LEARNER_PARAMETER, learner, "day", day), Integer.class);
    }

    @Override
    public StudyDays studyDays(UUID learner, Instant now) {
        var parameters = Map
            .of(LEARNER_PARAMETER, learner, JdbcReviewStore.NOW_PARAMETER, now.atOffset(ZoneOffset.UTC));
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

    /**
     * Runs before cards are erased, because their review logs hold the study days and the counts.
     * {@code erasedCards} are the IDs of exactly those cards, since a card that stays would count twice.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void keepStudyHistory(UUID learner, Collection<Long> erasedCards) {
        var parameters = cardCounting(learner)
            .addValue("erasedCards", erasedCards.toArray(Long[]::new), Types.ARRAY, "bigint");
        named.update(KEEP_DAILY_COUNTS, parameters);
        jdbc.update("""
            insert into kept_study_days(user_id, day)
            select distinct user_id, local_review_date from review_logs where user_id = ?
            on conflict (user_id, day) do nothing
            """, learner);
    }
}
