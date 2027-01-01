package com.revue.reviews.infrastructure.persistence;

import com.revue.reviews.application.AnswerTimes;
import com.revue.reviews.application.ExamAcesService;
import com.revue.reviews.application.ReviewProblem;
import com.revue.reviews.application.ReviewStore;
import com.revue.reviews.domain.AceMilestones;
import com.revue.reviews.domain.AttemptMode;
import com.revue.reviews.domain.ReviewRating;
import com.revue.shared.infrastructure.AfterCommit;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectReader;
import tools.jackson.databind.json.JsonMapper;

/** PostgreSQL queue projections and conditional writes within the learner's transaction. */
@Repository
public class JdbcReviewStore implements ReviewStore {
    private static final Logger LOG = LoggerFactory.getLogger(JdbcReviewStore.class);
    private static final String LEARNER_PARAMETER = "learner";
    private static final String TODAY_PARAMETER = "today";
    private static final String TOPIC_PARAMETER = "topic";
    private static final String OPERATION_ID = "operation.id";
    static final String DEFAULT_LIMIT_PARAMETER = "defaultNewCardLimit";
    static final String NEW_CARD_LIMIT = """
        select coalesce(
            (select daily_new_card_limit from study_settings where user_id = :learner), :defaultNewCardLimit)
        """;
    static final String NOW_PARAMETER = "reviewNow";
    private static final String COUNTS_AS_STUDY = """
        not exists (
            select 1 from deck_deletions r
            join decks d on d.owner_id = r.owner_id and d.deletion_id = r.request_id
            join cards c on c.deck_id = d.id
            where r.owner_id = :learner and r.restored_at is null and r.purged_at is null
                and r.undo_until <= :reviewNow and c.id = review_logs.card_id
            union all
            select 1 from cards c join card_deletions r on r.deck_id = c.deck_id and r.request_id = c.deletion_id
            where c.id = review_logs.card_id and r.undo_until <= :reviewNow
        )
        """;
    /** Every Manila day with a review that counts. Stopping at a day's first such review keeps a long history fast. */
    static final String STUDIED_DAYS = """
        select day from (select distinct local_review_date as day from review_logs where user_id = :learner) days
        where exists (
            select 1 from review_logs where user_id = :learner and local_review_date = day and
        """ + COUNTS_AS_STUDY + """
        )
        """;
    /** How many Manila days the learner ever studied. Deleting cards never takes a day away. */
    static final String DAYS_STUDIED = """
        select count(*) from (
            select local_review_date as day from review_logs where user_id = :learner
            union
            select day from kept_study_days where user_id = :learner
        ) days_ever_studied
        """;
    static final String NEW_CARD_ALLOWANCE = """
        select greatest(0, (
        """ + NEW_CARD_LIMIT + """
        ) - (
            select count(*) from review_logs
            where user_id = :learner and local_review_date = :today and expected_schedule_version = 0
                and
        """ + COUNTS_AS_STUDY + """
        )) as remaining
        """;
    // The shared-card join states its subset explicitly so PostgreSQL can estimate its size in the mixed cards table.
    private static final String STUDY_CARDS_START = """
        with study as (
        select c.id, c.retired_at, c.position, s.title as collection_title, s.publisher_name, s.created_at as collection_created,
            'set-' || s.id as topic_id
        from saved_sets saved join sets s on s.id = saved.set_id join cards c on c.set_id = s.id
        where saved.user_id = :learner and not saved.reviews_paused and c.set_id is not null
        union all
        select c.id, c.retired_at, c.position, d.title, null, d.created_at, 'deck-' || d.id
        from decks d
        """;
    private static final String STUDY_CARDS_END = """
        where d.owner_id = :learner and not d.archived and d.deletion_id is null and c.retired_at is null
        )
        """;
    private static final String STUDY_CARDS = STUDY_CARDS_START + """
        join cards c on c.deck_id = d.id
        """ + STUDY_CARDS_END;
    private static final String SCOPE_BY_TOPIC = """
        , scoped as (select * from study where cast(:topic as text) is null or topic_id = :topic)
        """;
    private static final String INITIALIZE = STUDY_CARDS + SCOPE_BY_TOPIC + """
        insert into schedules(user_id, card_id, scheduler_id, scheduler_state)
        select :learner, study.id, :profile, cast(:initialState as jsonb)
        from scoped study
        where study.retired_at is null
            and not exists (select 1 from schedules sc where sc.user_id = :learner and sc.card_id = study.id)
        on conflict (user_id, card_id) do nothing
        """;
    private static final String RATING_STATE = STUDY_CARDS + """
        , previous as (
            select request_id, card_id, rating, attempt_mode, expected_schedule_version, reviewed_content_version,
                reviewed_at, recommended_review_date, next_review_date, schedule_version_after
            from review_logs where user_id = :learner and request_id = :request
        ),
        current_schedule as (
            select c.id, study.collection_title, study.publisher_name, c.question, c.answer, c.explanation,
                c.memory_hook, c.source, c.content_version, sc.version, sc.scheduler_id as current_profile,
                sc.scheduler_state, sc.next_review_date as due,
                c.content_version <> :contentVersion as content_changed
            from study join cards c on c.id = study.id join schedules sc on sc.card_id = c.id
            where sc.user_id = :learner and c.id = :card and c.retired_at is null
                and not exists (select 1 from previous)
            for share of c
        )
        select sc.id, sc.collection_title, sc.publisher_name, sc.content_version, sc.version, sc.current_profile,
            sc.scheduler_state, sc.due, sc.content_changed, p.*,
            case when sc.content_changed then sc.question end as question,
            case when sc.content_changed then sc.answer end as answer,
            case when sc.content_changed then sc.explanation end as explanation,
            case when sc.content_changed then sc.memory_hook end as memory_hook,
            case when sc.content_changed then sc.source end as source,
            case when sc.version = 0 then (
        """ + NEW_CARD_ALLOWANCE + """
            ) else 0 end as new_cards_left
        from (values (1)) anchor(n) left join previous p on true left join current_schedule sc on true
        """;
    static final String EXAM_ORDER = "exam_date, exam_type = 'QUIZ', created_at, id";
    // The one queue order (plan section 9). Topics are listed by where their first card sits in it.
    private static final String QUEUE_ORDER = "version = 0, exam_rank nulls last, next_review_date nulls last, "
        + "collection_created, position, id";
    // A card started on the exam's own day can't help that exam, so new cards rank today's exams after later ones.
    private static final String EXAM_TOPICS = """
        , window_exams as (
            select id, name, row_number() over (order by
        """ + EXAM_ORDER + """
                ) as due_card_rank, row_number() over (order by exam_date = :today,
        """ + EXAM_ORDER + """
                ) as new_card_rank
            from exam_dates where user_id = :learner and exam_date between :today and :examWindowEnd
        ), exam_topics as (
            select coalesce('deck-' || covered.deck_id, 'set-' || covered.set_id) as covered_topic,
                min(due_card_rank) as due_card_rank, min(new_card_rank) as new_card_rank
            from window_exams exam
            join exam_date_collections covered on covered.user_id = :learner and covered.exam_id = exam.id
            group by covered_topic
        )
        """;
    // OFFSET 0 keeps queue enumeration on the learner's decks when PostgreSQL would scan the entire cards table.
    // Stale statistics after schedule repair produced 12.5 million join comparisons for one 5,000-card deck.
    static final String CARDS_IN_STUDY = STUDY_CARDS_START + """
        cross join lateral (
            select id, retired_at, position from cards where deck_id = d.id offset 0
        ) c
        """ + STUDY_CARDS_END;
    private static final String QUEUE_CARDS = CARDS_IN_STUDY + SCOPE_BY_TOPIC;
    private static final String TODAY_PROGRESS = QUEUE_CARDS
        + """
            , waits as (
                select card_id, max(next_review_date - local_review_date) as longest,
                    max(next_review_date - local_review_date) filter (where local_review_date < :today) as longest_before_today,
                    min(local_review_date) filter (where next_review_date - local_review_date >= :aceInterval) as ace_since
                from review_logs
                where user_id = :learner and next_review_date - local_review_date >= :keeperInterval
                group by card_id
            ), topic_counts as (
                select count(*) as cards, count(longest) as keepers, count(longest_before_today) as keepers_before_today,
                    count(*) filter (where longest >= :aceInterval) as aces,
                    count(*) filter (where longest_before_today >= :aceInterval) as aces_before_today
                from scoped left join waits on card_id = scoped.id where retired_at is null
            ), all_aces as (
                select count(ace_since) as aces, count(*) filter (where ace_since < :today) as aces_before_today from waits
            ), erased_aces as (
                select coalesce(sum(aces), 0) as aces,
                    coalesce(sum(aces) filter (where day < :today), 0) as aces_before_today
                from kept_card_counts where user_id = :learner
            ), kept_milestone as (
                select coalesce(max(aces), 0) as aces from ace_milestones where user_id = :learner
            )
            select topic_counts.*, greatest(all_aces.aces + erased_aces.aces, kept_milestone.aces) as all_aces,
                greatest(all_aces.aces_before_today + erased_aces.aces_before_today, kept_milestone.aces)
                    as all_aces_before_today
            from topic_counts cross join all_aces cross join erased_aces cross join kept_milestone
            """;
    private static final String QUEUE = QUEUE_CARDS + EXAM_TOPICS + """
        , library as (
            select study.*, coalesce(sc.version, 0) as version, sc.next_review_date, sc.card_id is null as unscheduled
            from scoped study
            left join lateral (
                select card_id, version, next_review_date from schedules
                where study.retired_at is null and user_id = :learner and card_id = study.id limit 1
            ) sc on true
        ), eligible as (
            select library.*, case when version = 0 then new_card_rank else due_card_rank end as exam_rank
            from library left join exam_topics on covered_topic = topic_id where retired_at is null
        ), allowance as (
        """ + NEW_CARD_ALLOWANCE + """
        ), before_today(days_studied) as (
        """ + DAYS_STUDIED + """
            where day < :today
        ), totals as (
            select (select count(*) from library) as total_cards, count(*) as available_cards,
                count(*) filter (where unscheduled) > 0 as missing_schedules,
                min(collection_title) filter (where cast(:topic as text) is not null) as topic_title,
                count(*) filter (where version > 0 and next_review_date <= :today) as due_cards,
                count(*) filter (where version = 0) as unintroduced_cards,
                least(count(*) filter (where :includeNew and version = 0), (select remaining from allowance))
                    as new_cards,
                min(next_review_date) filter (where version > 0) as next_date
            from eligible
        ), new_cards as (
            select * from eligible where :includeNew and version = 0 order by
        """ + QUEUE_ORDER + """
            limit (select remaining from allowance)
        ), candidates as (
            select *, row_number() over (order by
        """ + QUEUE_ORDER + """
            ) as queue_position from (
                select * from eligible where version > 0 and next_review_date <= :today
                union all
                select * from new_cards
            ) servable
        ), due_topics as (
            select topic_id, collection_title, exam_rank, count(*) as due, min(queue_position) as first_in_queue
            from candidates where cast(:topic as text) is null and version > 0
            group by topic_id, collection_title, exam_rank
        ), new_topics as (
            select topic_id, collection_title, exam_rank, count(*) as fresh, min(queue_position) as first_in_queue
            from candidates where cast(:topic as text) is null and version = 0 and exam_rank is not null
                and topic_id not in (select topic_id from due_topics)
            group by topic_id, collection_title, exam_rank
        ), batch as (
            select * from candidates order by queue_position limit :limit
        )
        select totals.*, batch.*, c.question, c.answer, c.explanation, c.memory_hook, c.source, c.content_version, (
            select coalesce(jsonb_agg(jsonb_build_object('id', topic_id, 'title', collection_title, 'dueCards', due,
                'examName', exam.name) order by first_in_queue), '[]'::jsonb)
            from due_topics left join window_exams exam on exam.due_card_rank = exam_rank
        ) as topics, (
            select coalesce(jsonb_agg(jsonb_build_object('id', topic_id, 'title', collection_title, 'newCards', fresh,
                'examName', exam.name) order by first_in_queue), '[]'::jsonb)
            from new_topics join window_exams exam on exam.new_card_rank = exam_rank
        ) as new_topics, case when cast(:topic as text) is null then (
            select jsonb_agg(jsonb_build_object('date', day, 'studied', exists (
                select 1 from review_logs where user_id = :learner and local_review_date = day and
        """ + COUNTS_AS_STUDY
        + """
                )) order by day) from (
                    select cast(:today as date) - n as day from generate_series(0, :studyWindowDays - 1) as offsets(n)
                ) recent
            ) else '[]'::jsonb end as study_days, case when cast(:pausedTopic as text) is not null then (
                select jsonb_build_object('topicTitle', min(collection_title),
                    'dueCards', count(*) filter (where version > 0 and next_review_date <= :today),
                    'newCards', least(count(*) filter (where version = 0), (select remaining from allowance)),
                    'unintroducedCards', count(*) filter (where version = 0))
                from eligible where topic_id = :pausedTopic
            ) end as continuation, case when :limit = 0 then (
                select min(undo_until) from (
                    select r.undo_until from deck_deletions r
                    where r.owner_id = :learner and r.restored_at is null and r.purged_at is null
                        and r.undo_until > :reviewNow
                        and exists (
                            select 1 from review_logs log join cards card on card.id = log.card_id
                            join decks deck on deck.id = card.deck_id
                            where log.user_id = :learner and log.local_review_date between cast(:today as date) - 6 and :today
                                and deck.owner_id = r.owner_id and deck.deletion_id = r.request_id
                        )
                    union all
                    select r.undo_until from decks d join card_deletions r on r.deck_id = d.id
                    where d.owner_id = :learner and r.restored_at is null and r.purged_at is null
                        and r.undo_until > :reviewNow
                        and exists (
                            select 1 from review_logs log join cards card on card.id = log.card_id
                            where log.user_id = :learner and log.local_review_date between cast(:today as date) - 6 and :today
                                and card.deck_id = r.deck_id and card.deletion_id = r.request_id
                        )
                ) pending_recovery
            ) end as recovery_expiry, case when :limit = 0 and cast(:topic as text) is null then (
                select days_studied + 1 from before_today
            ) end as study_day
            from totals left join batch on true left join cards c on c.id = batch.id
            order by batch.queue_position
            """;
    private static final int STUDY_WINDOW_DAYS = 30;
    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate named;
    private final JsonMapper json;
    private final ObjectReader studyDayList;
    private final ObjectReader topicList;
    private final ObjectReader newTopicList;
    private final Clock clock;

    public JdbcReviewStore(JdbcTemplate jdbc, JsonMapper json, Clock clock) {
        this.jdbc = jdbc;
        this.named = new NamedParameterJdbcTemplate(jdbc);
        this.json = json;
        this.studyDayList = json.readerForListOf(StudyDay.class);
        this.topicList = json.readerForListOf(Topic.class);
        this.newTopicList = json.readerForListOf(NewTopic.class);
        this.clock = clock;
    }

    @Override
    public int dailyNewCardLimit(UUID learner) {
        return named.queryForObject(
            NEW_CARD_LIMIT,
            Map.of(LEARNER_PARAMETER, learner, DEFAULT_LIMIT_PARAMETER, DEFAULT_DAILY_NEW_CARD_LIMIT),
            Integer.class);
    }

    @Override
    public void saveDailyNewCardLimit(UUID learner, int previousLimit, int limit) {
        jdbc.update("""
            insert into study_settings(user_id, daily_new_card_limit) values (?, ?)
            on conflict (user_id) do update set daily_new_card_limit = excluded.daily_new_card_limit
            """, learner, limit);
        AfterCommit.log(() -> {
            var event = LOG.atInfo();
            if (MDC.get(OPERATION_ID) == null) {
                event.addKeyValue(OPERATION_ID, UUID.randomUUID());
            }
            event.addKeyValue("event.name", "study.daily_new_card_limit_changed")
                .addKeyValue("event.outcome", "success")
                .addKeyValue("entity.type", "study_settings")
                .addKeyValue("actor.id", learner)
                .addKeyValue("state.from", previousLimit)
                .addKeyValue("state.to", limit)
                .log("Daily new card limit changed");
        });
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void initialize(UUID learner, String profile, String initialState, @Nullable String topic) {
        named.update(
            INITIALIZE,
            new MapSqlParameterSource().addValue(LEARNER_PARAMETER, learner)
                .addValue("profile", profile)
                .addValue("initialState", initialState)
                .addValue(TOPIC_PARAMETER, topic, java.sql.Types.VARCHAR));
    }

    @Override
    public QueueRead queue(
        UUID learner,
        LocalDate today,
        int limit,
        @Nullable String topic,
        boolean includeNew,
        @Nullable String pausedTopic) {
        var now = clock.instant();
        var parameters = new MapSqlParameterSource().addValue(LEARNER_PARAMETER, learner)
            .addValue(TODAY_PARAMETER, today)
            .addValue("examWindowEnd", today.plusDays(EXAM_FIRST_DAYS))
            .addValue(NOW_PARAMETER, now.atOffset(ZoneOffset.UTC))
            .addValue("limit", limit)
            .addValue(TOPIC_PARAMETER, topic, java.sql.Types.VARCHAR)
            .addValue("pausedTopic", pausedTopic, java.sql.Types.VARCHAR)
            .addValue("includeNew", includeNew)
            .addValue(DEFAULT_LIMIT_PARAMETER, DEFAULT_DAILY_NEW_CARD_LIMIT)
            .addValue("studyWindowDays", STUDY_WINDOW_DAYS);
        boolean isTopicSummary = topic != null && limit == 0;
        Long daysStudied = isTopicSummary
            ? named.queryForObject(DAYS_STUDIED, Map.of(LEARNER_PARAMETER, learner), Long.class)
            : null;
        TodayProgress progress = isTopicSummary ? todayProgress(learner, today, topic) : null;
        return named.query(QUEUE, parameters, rows -> {
            rows.next();
            boolean missingSchedules = rows.getBoolean("missing_schedules");
            List<StudyDay> studyDays = studyDayList.readValue(rows.getString("study_days"));
            long total = rows.getLong("total_cards");
            long available = rows.getLong("available_cards");
            long due = rows.getLong("due_cards");
            long fresh = rows.getLong("new_cards");
            long unintroduced = rows.getLong("unintroduced_cards");
            LocalDate next = rows.getObject("next_date", LocalDate.class);
            String topicTitle = rows.getString("topic_title");
            List<Topic> topics = topicList.readValue(rows.getString("topics"));
            List<NewTopic> newTopics = newTopicList.readValue(rows.getString("new_topics"));
            String continuation = rows.getString("continuation");
            Long studyDay = rows.getObject("study_day", Long.class);
            var recoveryExpiry = rows.getObject("recovery_expiry", OffsetDateTime.class);
            List<Card> cards = new ArrayList<>();
            do {
                if (rows.getObject("id") != null) {
                    cards.add(card(rows));
                }
            } while (rows.next());
            var queue = new Queue(
                total,
                available,
                due,
                fresh,
                next,
                List.copyOf(cards),
                List.copyOf(topics),
                List.copyOf(newTopics),
                studyDays,
                topicTitle,
                unintroduced,
                continuation == null ? null : json.readValue(continuation, Continuation.class),
                recoveryExpiry == null ? null : Duration.between(now, recoveryExpiry.toInstant()).toMillis(),
                daysStudied,
                studyDay,
                progress);
            return new QueueRead(queue, missingSchedules);
        });
    }

    private TodayProgress todayProgress(UUID learner, LocalDate today, String topic) {
        return named.queryForObject(
            TODAY_PROGRESS,
            Map.of(
                LEARNER_PARAMETER,
                learner,
                TODAY_PARAMETER,
                today,
                TOPIC_PARAMETER,
                topic,
                "keeperInterval",
                ExamAcesService.KEEPER_MIN_INTERVAL_DAYS,
                "aceInterval",
                AceMilestones.MIN_INTERVAL_DAYS),
            (row, _) -> new TodayProgress(
                today,
                row.getLong("cards"),
                row.getLong("keepers"),
                row.getLong("keepers_before_today"),
                row.getLong("aces"),
                row.getLong("aces_before_today"),
                row.getLong("all_aces"),
                row.getLong("all_aces_before_today")));
    }

    @Override
    public Optional<Logged> logged(UUID learner, UUID requestId) {
        return jdbc
            .query(
                "select * from review_logs where user_id = ? and request_id = ?",
                (row, _) -> logged(row, requestId),
                learner,
                requestId)
            .stream()
            .findFirst();
    }

    private static Logged logged(ResultSet row, UUID requestId) throws SQLException {
        var input = new Rating(
            ReviewRating.valueOf(row.getString("rating")),
            AttemptMode.valueOf(row.getString("attempt_mode")),
            requestId,
            row.getLong("expected_schedule_version"),
            row.getInt("reviewed_content_version"));
        var result = new Result(
            row.getString("card_id"),
            requestId,
            row.getTimestamp("reviewed_at").toInstant(),
            row.getObject("recommended_review_date", LocalDate.class),
            row.getObject("next_review_date", LocalDate.class),
            row.getLong("schedule_version_after"));
        return new Logged(input, result);
    }

    @Override
    public RatingState ratingState(UUID learner, long cardId, Rating input, LocalDate today) {
        return named.queryForObject(
            RATING_STATE,
            Map.of(
                LEARNER_PARAMETER,
                learner,
                "card",
                cardId,
                "request",
                input.requestId(),
                "contentVersion",
                input.contentVersion(),
                TODAY_PARAMETER,
                today,
                NOW_PARAMETER,
                clock.instant().atOffset(ZoneOffset.UTC),
                DEFAULT_LIMIT_PARAMETER,
                DEFAULT_DAILY_NEW_CARD_LIMIT),
            (row, _) -> readRatingState(row, input.requestId()));
    }

    private static RatingState readRatingState(ResultSet row, UUID requestId) throws SQLException {
        if (row.getObject("request_id") != null) {
            return new RatingState.Replay(logged(row, requestId));
        }
        String profile = row.getString("current_profile");
        if (profile == null) {
            return new RatingState.Unavailable();
        }
        var schedule = new Schedule(
            profile,
            row.getString("scheduler_state"),
            row.getLong("version"),
            row.getObject("due", LocalDate.class));
        var changedCard = row.getBoolean("content_changed") ? card(row) : null;
        return new RatingState.Available(schedule, row.getInt("new_cards_left"), changedCard);
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public boolean saveRating(
        UUID learner,
        Rating input,
        AnswerTimes times,
        Result result,
        LocalDate day,
        String profile,
        String state) {
        return jdbc.queryForObject(
            """
                with inserted as (
                    insert into review_logs(user_id, card_id, request_id, review_contract, rating, attempt_mode,
                        expected_schedule_version, reviewed_content_version, reviewed_at, local_review_date,
                        scheduler_id, recommended_review_date, next_review_date, schedule_version_after,
                        reveal_ms, rating_ms, answer_typed)
                    values (?, ?, ?, 'mvp-1', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    on conflict (user_id, request_id) do nothing
                    returning user_id, card_id, expected_schedule_version, reviewed_content_version, reviewed_at,
                        recommended_review_date, next_review_date, schedule_version_after
                ), advanced as (
                    update schedules s set scheduler_state = cast(? as jsonb), last_reviewed_at = i.reviewed_at,
                        last_reviewed_content_version = i.reviewed_content_version,
                        recommended_review_date = i.recommended_review_date, next_review_date = i.next_review_date,
                        version = i.schedule_version_after
                    from inserted i
                    where s.user_id = i.user_id and s.card_id = i.card_id and s.version = i.expected_schedule_version
                    returning 1
                )
                select exists (select 1 from inserted) as inserted, exists (select 1 from advanced) as advanced
                """,
            (row, _) -> ratingWasSaved(row),
            learner,
            Long.parseLong(result.cardId()),
            input.requestId(),
            input.rating().name(),
            input.attemptMode().name(),
            input.expectedVersion(),
            input.contentVersion(),
            Timestamp.from(result.reviewedAt()),
            day,
            profile,
            result.recommendedReviewDate(),
            result.nextReviewDate(),
            result.scheduleVersion(),
            times.revealMs(),
            times.ratingMs(),
            times.answerTyped(),
            state);
    }

    private static boolean ratingWasSaved(ResultSet row) throws SQLException {
        if (!row.getBoolean("inserted")) {
            return false;
        }
        if (!row.getBoolean("advanced")) {
            throw new ReviewProblem(ReviewProblem.Kind.STALE_SCHEDULE);
        }
        return true;
    }

    @Override
    public void saved(UUID learner, Rating input, Result result) {
        AfterCommit.log(() -> {
            var event = LOG.atInfo();
            if (MDC.get(OPERATION_ID) == null) {
                event.addKeyValue(OPERATION_ID, input.requestId());
            }
            event.addKeyValue("event.name", "review.saved")
                .addKeyValue("event.outcome", "success")
                .addKeyValue("entity.type", "review")
                .addKeyValue("entity.id", input.requestId())
                .addKeyValue("actor.id", learner)
                .addKeyValue("card.id", result.cardId())
                .addKeyValue("state.from", input.expectedVersion())
                .addKeyValue("state.to", result.scheduleVersion())
                .log("Review saved");
        });
    }

    private static Card card(ResultSet row) throws SQLException {
        return new Card(
            row.getString("id"),
            row.getString("question"),
            row.getString("answer"),
            row.getString("explanation"),
            row.getString("memory_hook"),
            row.getString("source"),
            List.of(),
            row.getString("collection_title"),
            row.getString("publisher_name"),
            row.getInt("content_version"),
            row.getLong("version"));
    }
}
