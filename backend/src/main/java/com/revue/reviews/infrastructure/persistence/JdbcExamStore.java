package com.revue.reviews.infrastructure.persistence;

import com.revue.reviews.application.ExamAcesService;
import com.revue.reviews.application.ExamProblem;
import com.revue.reviews.application.ExamStore;
import com.revue.reviews.application.ReviewStore;
import com.revue.reviews.domain.AceMilestones;
import com.revue.reviews.domain.DailyReviewScheduler;
import com.revue.reviews.domain.ExamFeel;
import com.revue.reviews.domain.ExamScore;
import com.revue.reviews.domain.ExamType;
import com.revue.reviews.domain.MemoryModel.Memory;
import com.revue.reviews.domain.NewCardPace;
import com.revue.reviews.infrastructure.fsrs.FsrsMemoryModel;
import com.revue.shared.infrastructure.AfterCommit;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

/** PostgreSQL exam dates. The service's learner lock serializes one learner's changes. */
@Repository
public class JdbcExamStore implements ExamStore {
    private enum ResultField {
        FEEL,
        SCORE
    }

    private static final Logger LOG = LoggerFactory.getLogger(JdbcExamStore.class);
    private static final String LEARNER = "learner";
    private static final String EXAM = "exam";
    private static final String COVERS = "covers";
    private static final String ABSENT = "absent";
    private static final String PRESENT = "present";
    private static final String EXAMS_PARAMETER = "exams";
    private static final String ASK_AFTER = "askAfter";
    private static final String EXAMS = """
        select e.id, e.name, e.exam_date, e.exam_type, e.result_feel, e.result_score, e.result_total,
            e.result_score_kind, e.result_at, e.result_ask_after, e.pause_answered, array(
            select coalesce('deck-' || covered.deck_id, 'set-' || covered.set_id)
            from exam_date_collections covered left join decks d on d.id = covered.deck_id
            left join saved_sets saved on saved.user_id = covered.user_id and saved.set_id = covered.set_id
            where covered.user_id = e.user_id and covered.exam_id = e.id
                and d.deletion_id is null and (covered.set_id is null or saved.set_id is not null)
            order by covered.deck_id nulls last, covered.set_id
        ) as covers
        from exam_dates e where e.user_id = :learner
        order by
        """ + JdbcReviewStore.EXAM_ORDER;
    private static final String CHOICES = """
        select 'deck-' || d.id as topic_id, d.title, false as saved_reviewer, d.archived as paused, d.id as library_order,
            exists (select 1 from cards c where c.deck_id = d.id and c.retired_at is null) as has_cards
        from decks d where d.owner_id = :learner and d.deletion_id is null
        union all
        select 'set-' || s.id, s.title, true, saved.reviews_paused, s.id,
            exists (select 1 from cards c where c.set_id = s.id and c.retired_at is null)
        from saved_sets saved join sets s on s.id = saved.set_id where saved.user_id = :learner
        order by saved_reviewer, library_order
        """;
    private static final String SAVE = """
        insert into exam_dates(user_id, id, name, exam_date, exam_type, created_at, updated_at)
        values (:learner, :exam, :name, :date, :type, clock_timestamp(), clock_timestamp())
        on conflict (user_id, id) do update set name = excluded.name, exam_date = excluded.exam_date,
            exam_type = excluded.exam_type, updated_at = excluded.updated_at
        """;
    private static final String CLEAR_RESULT = """
        result_feel = null, result_score = null, result_total = null, result_score_kind = null, result_at = null,
            result_notice_version = null
        """;
    private static final String SAVE_WITH_NEW_DATE = SAVE + ", result_ask_after = null, pause_answered = false, "
        + CLEAR_RESULT;
    // Leaves the decks in Recently deleted and the reviewers removed from the Library, which the learner can't see.
    private static final String UNCOVER_LIBRARY = """
        delete from exam_date_collections covered
        where covered.user_id = :learner and covered.exam_id = :exam and (
            exists (select 1 from decks d where d.id = covered.deck_id and d.deletion_id is null)
            or exists (
                select 1 from saved_sets saved where saved.user_id = covered.user_id and saved.set_id = covered.set_id
            )
        )
        """;
    private static final String COVER = """
        insert into exam_date_collections(user_id, exam_id, deck_id, set_id)
        select :learner, :exam, d.id, null from decks d
        where d.owner_id = :learner and d.deletion_id is null and 'deck-' || d.id in (:covers)
        union all
        select :learner, :exam, null, saved.set_id from saved_sets saved
        where saved.user_id = :learner and 'set-' || saved.set_id in (:covers)
        """;
    // A deck two exams cover waits for the earlier one. Each card is in one deck or reviewer (cards_one_container).
    // OFFSET 0 keeps each covered deck on its index, for the stale statistics described at JdbcReviewStore.QUEUE.
    private static final String COVERED_CARDS = """
        with covered_topics as (
            select min(e.exam_date) as first_day, covered.user_id, covered.deck_id, covered.set_id from exam_dates e
            join exam_date_collections covered on covered.user_id = e.user_id and covered.exam_id = e.id
            where e.user_id = :learner and e.exam_date between :firstDay and :lastDay
            group by covered.user_id, covered.deck_id, covered.set_id
        ), covered_cards as (
            select c.id, d.archived as paused, covered.first_day
            from covered_topics covered join decks d on d.id = covered.deck_id
            cross join lateral (select id, retired_at from cards where deck_id = d.id offset 0) c
            where d.deletion_id is null and c.retired_at is null
            union all
            select c.id, saved.reviews_paused, covered.first_day
            from covered_topics covered
            join saved_sets saved on saved.user_id = covered.user_id and saved.set_id = covered.set_id
            cross join lateral (select id, retired_at from cards where set_id = saved.set_id offset 0) c
            where c.retired_at is null
        )
        """;
    private static final String WAITING_CARDS = COVERED_CARDS + """
        , waiting as (
            select c.first_day, count(*) as waiting from covered_cards c
            where not c.paused and not exists (
                select 1 from schedules s where s.user_id = :learner and s.card_id = c.id and s.version > 0
            )
            group by c.first_day
        )
        select pace.daily_limit, pace.left_today, waiting.first_day, waiting.waiting
        from (select (
        """ + JdbcReviewStore.NEW_CARD_LIMIT + """
        ) as daily_limit, (
        """ + JdbcReviewStore.NEW_CARD_ALLOWANCE + """
        ) as left_today) pace
        left join waiting on true
        order by waiting.first_day
        """;
    private static final String STUDY_DONE = COVERED_CARDS + """
        select count(distinct log.card_id) as cards, count(distinct log.local_review_date) as days
        from covered_cards c join review_logs log on log.user_id = :learner and log.card_id = c.id
        """;
    // COVERED_CARDS joins every exam on the same day, and these cards belong to one exam each.
    private static final String EXAM_CARDS = """
        with exam_cards as (
            select covered.exam_id, c.id, d.archived as paused, 'deck-' || d.id as topic_id, c.created_at
            from exam_date_collections covered join decks d on d.id = covered.deck_id
            cross join lateral (select id, retired_at, created_at from cards where deck_id = d.id offset 0) c
            where covered.user_id = :learner and covered.exam_id in (:exams)
                and d.deletion_id is null and c.retired_at is null
            union all
            select covered.exam_id, c.id, saved.reviews_paused, 'set-' || saved.set_id, c.created_at
            from exam_date_collections covered
            join saved_sets saved on saved.user_id = covered.user_id and saved.set_id = covered.set_id
            cross join lateral (select id, retired_at, created_at from cards where set_id = saved.set_id offset 0) c
            where covered.user_id = :learner and covered.exam_id in (:exams) and c.retired_at is null
        )
        """;
    private static final String CARD_MEMORY = EXAM_CARDS + """
        select c.paused, coalesce(s.version, 0) > 0 as reviewed,
            case when s.version > 0 and s.scheduler_id = :profile
                then cast(s.scheduler_state ->> '""" + FsrsMemoryModel.STABILITY_FIELD + """
        ' as double precision) end as stability,
            case when s.version > 0 and s.scheduler_id = :profile
                then cast(s.scheduler_state ->> '""" + FsrsMemoryModel.LAST_REVIEW_FIELD + """
        ' as timestamptz) end as last_review
        from exam_cards c left join schedules s on s.user_id = :learner and s.card_id = c.id
        """;
    private static final String STUDY_DAYS = EXAM_CARDS + """
        select e.id, count(distinct log.local_review_date) as days
        from exam_dates e left join exam_cards c on c.exam_id = e.id
        left join review_logs log on log.user_id = e.user_id and log.card_id = c.id
            and log.local_review_date <= e.exam_date
        where e.user_id = :learner and e.id in (:exams)
        group by e.id
        """;
    private static final String ACES_BY_DECK = EXAM_CARDS + """
        , progress as (
            select c.topic_id, c.paused, s.version > 0 as reviewed, s.next_review_date,
                max(log.next_review_date - log.local_review_date) as longest_wait
            from exam_cards c
            left join schedules s on s.user_id = :learner and s.card_id = c.id
            left join review_logs log on log.user_id = :learner and log.card_id = c.id
                and log.next_review_date - log.local_review_date >= :keeperInterval
                and log.local_review_date <= :examDay
            where c.created_at < :dayAfterExam
            group by c.id, c.topic_id, c.paused, s.version, s.next_review_date
        )
        select topic_id, count(*) as cards, count(*) filter (where reviewed) as reviewed_cards,
            count(longest_wait) as keepers, count(*) filter (where longest_wait >= :aceInterval) as aces,
            coalesce(bool_or(longest_wait is not null and not paused and next_review_date < :examDay), false)
                as keepers_due_before_exam
        from progress group by topic_id order by topic_id
        """;
    private final NamedParameterJdbcTemplate jdbc;
    private final Clock clock;

    public JdbcExamStore(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = new NamedParameterJdbcTemplate(jdbc);
        this.clock = clock;
    }

    @Override
    public List<SavedExam> exams(UUID learner) {
        return jdbc.query(EXAMS, new MapSqlParameterSource(LEARNER, learner), JdbcExamStore::toSavedExam);
    }

    @Override
    public List<Choice> choices(UUID learner) {
        return jdbc.query(
            CHOICES,
            new MapSqlParameterSource(LEARNER, learner),
            (row, _) -> new Choice(
                row.getString("topic_id"),
                row.getString("title"),
                row.getBoolean("saved_reviewer"),
                row.getBoolean("paused"),
                row.getBoolean("has_cards")));
    }

    @Override
    public void save(UUID learner, Exam exam, Optional<SavedExam> previous) {
        Set<ExamField> changes = previous.map(saved -> changes(saved, exam)).orElse(Set.of());
        if (previous.isPresent() && changes.isEmpty()) {
            return;
        }
        var parameters = examOf(learner, exam.id()).addValue("name", exam.name())
            .addValue("date", exam.date())
            .addValue("type", exam.type().name())
            .addValue(COVERS, exam.covers());
        jdbc.update(changes.contains(ExamField.DATE) ? SAVE_WITH_NEW_DATE : SAVE, parameters);
        jdbc.update(UNCOVER_LIBRARY, parameters);
        if (jdbc.update(COVER, parameters) != exam.covers().size()) {
            throw new ExamProblem(ExamProblem.Kind.DECK_UNAVAILABLE);
        }
        if (previous.isEmpty()) {
            logAfterCommit("exam.created", learner, exam.id(), ABSENT, PRESENT, Set.of());
        } else {
            logAfterCommit("exam.changed", learner, exam.id(), PRESENT, PRESENT, changes);
        }
    }

    private static Set<ExamField> changes(SavedExam saved, Exam exam) {
        Set<ExamField> changes = exam.changesFrom(saved.exam());
        if (changes.contains(ExamField.DATE) && saved.result() != null) {
            changes.add(ExamField.RESULT);
        }
        return changes;
    }

    @Override
    public void saveResult(UUID learner, SavedExam previous, ExamResult result) {
        ExamResult saved = previous.result();
        var changes = EnumSet.noneOf(ResultField.class);
        if (saved == null || saved.feel() != result.feel()) {
            changes.add(ResultField.FEEL);
        }
        if (!Objects.equals(saved == null ? null : saved.score(), result.score())) {
            changes.add(ResultField.SCORE);
        }
        if (changes.isEmpty()) {
            return;
        }
        ExamScore score = result.score();
        jdbc.update(
            """
                update exam_dates set result_feel = :feel, result_score = :score, result_total = :total,
                    result_score_kind = :kind, result_at = :changedAt, result_ask_after = :askAfter,
                    result_notice_version = (select privacy_notice_version from users where id = :learner)
                where user_id = :learner and id = :exam
                """,
            examOf(learner, previous.exam().id()).addValue("feel", result.feel().name())
                .addValue("score", score == null ? null : score.score(), Types.NUMERIC)
                .addValue("total", score == null ? null : score.total(), Types.NUMERIC)
                .addValue("kind", score == null ? null : score.kind().name(), Types.VARCHAR)
                .addValue("changedAt", result.changedAt().atOffset(ZoneOffset.UTC))
                .addValue(ASK_AFTER, saved == null ? null : previous.askAfter(), Types.DATE));
        logAfterCommit(
            "exam.result_saved",
            learner,
            previous.exam().id(),
            saved == null ? ABSENT : PRESENT,
            PRESENT,
            changes);
    }

    @Override
    public void removeResult(UUID learner, UUID examId, LocalDate askAfter) {
        jdbc.update(
            "update exam_dates set result_ask_after = :askAfter, " + CLEAR_RESULT
                + " where user_id = :learner and id = :exam",
            examOf(learner, examId).addValue(ASK_AFTER, askAfter));
        logAfterCommit("exam.result_removed", learner, examId, PRESENT, ABSENT, Set.of());
    }

    @Override
    public void askAfter(UUID learner, SavedExam previous, LocalDate day) {
        if (day.equals(previous.askAfter())) {
            return;
        }
        UUID examId = previous.exam().id();
        jdbc.update(
            "update exam_dates set result_ask_after = :askAfter where user_id = :learner and id = :exam",
            examOf(learner, examId).addValue(ASK_AFTER, day));
        logAfterCommit("exam.result_question_hidden", learner, examId, "asking", "hidden", Set.of());
    }

    @Override
    public void savePauseAnswer(UUID learner, SavedExam previous) {
        if (previous.pauseAnswered()) {
            return;
        }
        UUID examId = previous.exam().id();
        jdbc.update(
            "update exam_dates set pause_answered = true where user_id = :learner and id = :exam",
            examOf(learner, examId));
        logAfterCommit("exam.pause_answered", learner, examId, "asking", "answered", Set.of());
    }

    @Override
    public Map<UUID, Long> studyDays(UUID learner, List<UUID> examIds) {
        var days = new HashMap<UUID, Long>();
        jdbc.query(
            STUDY_DAYS,
            examsOf(learner, examIds),
            (RowCallbackHandler) row -> days.put(row.getObject("id", UUID.class), row.getLong("days")));
        return days;
    }

    @Override
    public List<DeckAces> acesByDeck(UUID learner, Exam exam) {
        return jdbc.query(
            ACES_BY_DECK,
            examsOf(learner, List.of(exam.id())).addValue("examDay", exam.date())
                .addValue(
                    "dayAfterExam",
                    exam.date().plusDays(1).atStartOfDay(DailyReviewScheduler.STUDENT_ZONE).toOffsetDateTime())
                .addValue("keeperInterval", ExamAcesService.KEEPER_MIN_INTERVAL_DAYS)
                .addValue("aceInterval", AceMilestones.MIN_INTERVAL_DAYS),
            (row, _) -> new DeckAces(
                row.getString("topic_id"),
                row.getLong("cards"),
                row.getLong("reviewed_cards"),
                row.getLong("keepers"),
                row.getLong("aces"),
                row.getBoolean("keepers_due_before_exam")));
    }

    @Override
    public List<CoveredCard> coveredCards(UUID learner, UUID examId, String schedulerId) {
        return jdbc.query(
            CARD_MEMORY,
            examsOf(learner, List.of(examId)).addValue("profile", schedulerId),
            (row, _) -> new CoveredCard(row.getBoolean("paused"), row.getBoolean("reviewed"), memory(row)));
    }

    private static @Nullable Memory memory(ResultSet row) throws SQLException {
        double stability = row.getDouble("stability");
        return row.wasNull()
            ? null
            : new Memory(stability, row.getObject("last_review", OffsetDateTime.class).toInstant());
    }

    @Override
    public void addForecast(UUID learner, UUID examId, Forecast forecast, int limit) {
        jdbc.update("""
            delete from exam_forecasts where id in (
                select id from exam_forecasts where user_id = :learner and exam_id = :exam
                order by id offset :kept
            )
            """, examOf(learner, examId).addValue("kept", limit - 1));
        jdbc.update(
            """
                insert into exam_forecasts(user_id, exam_id, recorded_at, exam_date, days_left, covers, covered_cards,
                    unstarted_cards, reviewed_cards, predicted_recall, scheduler_id)
                values (:learner, :exam, :recordedAt, :date, :daysLeft, :covers, :covered, :unstarted, :reviewed,
                    :recall, :profile)
                """,
            examOf(learner, examId).addValue("recordedAt", forecast.recordedAt().atOffset(ZoneOffset.UTC))
                .addValue("date", forecast.examDate())
                .addValue("daysLeft", forecast.daysLeft())
                .addValue(COVERS, forecast.covers().toArray(String[]::new), Types.ARRAY, "text")
                .addValue("covered", forecast.coveredCards())
                .addValue("unstarted", forecast.unstartedCards())
                .addValue("reviewed", forecast.reviewedCards())
                .addValue("recall", forecast.predictedRecall(), Types.DOUBLE)
                .addValue("profile", forecast.schedulerId()));
    }

    @Override
    public void remove(UUID learner, UUID examId) {
        int removed = jdbc
            .update("delete from exam_dates where user_id = :learner and id = :exam", examOf(learner, examId));
        if (removed == 1) {
            logAfterCommit("exam.removed", learner, examId, PRESENT, ABSENT, Set.of());
        }
    }

    @Override
    public WaitingCards waitingCards(UUID learner, LocalDate firstDay, LocalDate lastDay, LocalDate today) {
        var parameters = examDays(learner, firstDay, lastDay).addValue("today", today)
            .addValue(JdbcReviewStore.NOW_PARAMETER, clock.instant().atOffset(ZoneOffset.UTC))
            .addValue(JdbcReviewStore.DEFAULT_LIMIT_PARAMETER, ReviewStore.DEFAULT_DAILY_NEW_CARD_LIMIT);
        var days = new TreeMap<LocalDate, Long>();
        var pace = new AtomicReference<NewCardPace>();
        jdbc.query(WAITING_CARDS, parameters, (RowCallbackHandler) row -> {
            pace.set(new NewCardPace(row.getInt("left_today"), row.getInt("daily_limit")));
            LocalDate day = row.getObject("first_day", LocalDate.class);
            if (day != null) {
                days.put(day, row.getLong("waiting"));
            }
        });
        return new WaitingCards(days, pace.get());
    }

    @Override
    public StudyDone studyDone(UUID learner, LocalDate examDay) {
        return jdbc.queryForObject(
            STUDY_DONE,
            examDays(learner, examDay, examDay),
            (row, _) -> new StudyDone(row.getLong("cards"), row.getLong("days")));
    }

    private static MapSqlParameterSource examOf(UUID learner, UUID examId) {
        return new MapSqlParameterSource(LEARNER, learner).addValue(EXAM, examId);
    }

    private static MapSqlParameterSource examsOf(UUID learner, List<UUID> examIds) {
        return new MapSqlParameterSource(LEARNER, learner).addValue(EXAMS_PARAMETER, examIds);
    }

    private static MapSqlParameterSource examDays(UUID learner, LocalDate firstDay, LocalDate lastDay) {
        return new MapSqlParameterSource(LEARNER, learner).addValue("firstDay", firstDay).addValue("lastDay", lastDay);
    }

    private static SavedExam toSavedExam(ResultSet row, int index) throws SQLException {
        return new SavedExam(
            toExam(row),
            toResult(row),
            row.getObject("result_ask_after", LocalDate.class),
            row.getBoolean("pause_answered"));
    }

    private static @Nullable ExamResult toResult(ResultSet row) throws SQLException {
        String feel = row.getString("result_feel");
        if (feel == null) {
            return null;
        }
        Instant changedAt = row.getObject("result_at", OffsetDateTime.class).toInstant();
        return new ExamResult(ExamFeel.valueOf(feel), toScore(row), changedAt);
    }

    private static @Nullable ExamScore toScore(ResultSet row) throws SQLException {
        String kind = row.getString("result_score_kind");
        return kind == null
            ? null
            : new ExamScore(
                row.getBigDecimal("result_score"),
                row.getBigDecimal("result_total"),
                ExamScore.Kind.valueOf(kind));
    }

    private static Exam toExam(ResultSet row) throws SQLException {
        return new Exam(
            row.getObject("id", UUID.class),
            row.getString("name"),
            row.getObject("exam_date", LocalDate.class),
            ExamType.valueOf(row.getString("exam_type")),
            List.of((String[]) row.getArray(COVERS).getArray()));
    }

    private static void logAfterCommit(
        String eventName,
        UUID learner,
        UUID examId,
        String stateFrom,
        String stateTo,
        Set<? extends Enum<?>> changedFields) {
        AfterCommit.log(() -> {
            var event = LOG.atInfo();
            // HTTP requests already carry operation.id in MDC; ECS rejects duplicate nested fields.
            if (MDC.get("operation.id") == null) {
                event.addKeyValue("operation.id", UUID.randomUUID());
            }
            if (!changedFields.isEmpty()) {
                event.addKeyValue(
                    "exam.changed_fields",
                    changedFields.stream().map(field -> field.name().toLowerCase(Locale.ROOT)).toList());
            }
            event.addKeyValue("event.name", eventName)
                .addKeyValue("event.outcome", "success")
                .addKeyValue("entity.type", EXAM)
                .addKeyValue("entity.id", examId)
                .addKeyValue("actor.id", learner)
                .addKeyValue("state.from", stateFrom)
                .addKeyValue("state.to", stateTo)
                .log("Exam date changed");
        });
    }
}
