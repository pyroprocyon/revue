package com.revue.content.infrastructure.persistence;

import com.revue.content.application.PublicSetQueries;
import com.revue.content.application.TrialCards;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
class JdbcPublicSetQueries implements PublicSetQueries {
    private static final String OVERVIEW_FIELDS = """
        select s.id, s.set_key, s.title, s.description, s.publisher_name, s.subject, s.save_allowed,
            (select count(*) from cards c where c.set_id = s.id and c.retired_at is null) as card_count
        """;
    private static final String OVERVIEW = OVERVIEW_FIELDS + ", cast(null as text) as sample_question from ";
    private static final String ACTIVE_SETS = "sets s where s.retired_at is null";
    private static final String SUBJECT = "coalesce(nullif(btrim(s.subject), ''), 'Other subjects')";
    private static final String LIST_SCOPE = ACTIVE_SETS + " and (s.save_allowed or not :saveableOnly)"
        + " and (cast(:subject as text) is null or " + SUBJECT + " = :subject)"
        + " and (:search = '' or strpos(lower(s.title), lower(:search)) > 0)";
    private static final String PAGE_ORDER = " order by s.title, s.id limit :limit";
    private static final String ONBOARDING_SCOPE = ACTIVE_SETS
        + " and not s.save_allowed and s.set_key in (:keys) order by s.title, s.id";
    private static final String REVIEWERS = OVERVIEW_FIELDS + """
        , greatest(s.updated_at, (select max(c.updated_at) from cards c where c.set_id = s.id)) as last_modified,
            first_cards.content_key, first_cards.question, first_cards.answer, first_cards.explanation,
            first_cards.source
        from sets s
        left join lateral (
            select c.content_key, c.question, c.answer, c.explanation, c.source, c.position, c.id
            from cards c where c.set_id = s.id and c.retired_at is null
            order by c.position, c.id limit :limit
        ) first_cards on true
        where s.retired_at is null
        order by s.title, s.id, first_cards.position, first_cards.id
        """;
    private final JdbcClient jdbc;

    JdbcPublicSetQueries(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public List<Overview> list(
        String afterTitle,
        long afterId,
        int limit,
        boolean saveableOnly,
        @Nullable String subject,
        String search) {
        var page = afterId == 0
            ? jdbc.sql(OVERVIEW + LIST_SCOPE + PAGE_ORDER)
            : jdbc.sql(OVERVIEW + LIST_SCOPE + " and (s.title, s.id) > (:title, :id)" + PAGE_ORDER)
                .param("title", afterTitle)
                .param("id", afterId);
        return page.param("saveableOnly", saveableOnly)
            .param("subject", subject, Types.VARCHAR)
            .param("search", search)
            .param("limit", limit)
            .query(Overview.class)
            .list();
    }

    @Override
    public List<Subject> subjects() {
        String sql = "select " + SUBJECT + " as subject, count(*) as topic_count from " + ACTIVE_SETS
            + " and s.save_allowed group by 1 order by 1";
        return jdbc.sql(sql).query(Subject.class).list();
    }

    @Override
    public List<Overview> onboarding(List<String> keys) {
        return jdbc.sql(OVERVIEW + ONBOARDING_SCOPE).param("keys", keys).query(Overview.class).list();
    }

    @Override
    public List<Reviewer> reviewers(int firstCardCount) {
        return jdbc.sql(REVIEWERS).param("limit", firstCardCount).query(JdbcPublicSetQueries::readReviewers);
    }

    private static List<Reviewer> readReviewers(ResultSet rows) throws SQLException {
        Map<Long, ReviewerRows> reviewers = new LinkedHashMap<>();
        while (rows.next()) {
            long id = rows.getLong("id");
            ReviewerRows reviewer = reviewers.get(id);
            if (reviewer == null) {
                reviewer = ReviewerRows.read(rows);
                reviewers.put(id, reviewer);
            }
            reviewer.addCard(rows);
        }
        return reviewers.values().stream().map(ReviewerRows::reviewer).toList();
    }

    private record ReviewerRows(
        long id,
        String setKey,
        String title,
        String description,
        String publisherName,
        String subject,
        long cardCount,
        boolean saveAllowed,
        OffsetDateTime lastModified,
        List<TrialCards.TrialCard> cards) {

        static ReviewerRows read(ResultSet rows) throws SQLException {
            return new ReviewerRows(
                rows.getLong("id"),
                rows.getString("set_key"),
                rows.getString("title"),
                rows.getString("description"),
                rows.getString("publisher_name"),
                rows.getString("subject"),
                rows.getLong("card_count"),
                rows.getBoolean("save_allowed"),
                rows.getObject("last_modified", OffsetDateTime.class),
                new ArrayList<>());
        }

        void addCard(ResultSet rows) throws SQLException {
            String key = rows.getString("content_key");
            if (key != null) {
                cards.add(
                    new TrialCards.TrialCard(
                        key,
                        rows.getString("question"),
                        rows.getString("answer"),
                        rows.getString("explanation"),
                        rows.getString("source")));
            }
        }

        Reviewer reviewer() {
            String sampleQuestion = cards.isEmpty() ? null : cards.getFirst().question();
            var overview = new Overview(
                id,
                setKey,
                title,
                description,
                publisherName,
                subject,
                cardCount,
                saveAllowed,
                sampleQuestion);
            return new Reviewer(overview, new TrialCards(title, publisherName, cards), lastModified);
        }
    }
}
