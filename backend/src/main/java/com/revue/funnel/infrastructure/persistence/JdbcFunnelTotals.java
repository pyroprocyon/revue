package com.revue.funnel.infrastructure.persistence;

import com.revue.funnel.application.FunnelTotals;
import com.revue.funnel.domain.CountedStep;
import java.util.Map;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
class JdbcFunnelTotals implements FunnelTotals {
    private static final int SAVE_TIMEOUT_SECONDS = 5;

    private final NamedParameterJdbcTemplate jdbc;

    JdbcFunnelTotals(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Checks each tag here, while the database is awake, so a tag works as soon as the maintainer adds it. */
    @Override
    @Transactional(timeout = SAVE_TIMEOUT_SECONDS)
    public void add(Map<CountedStep, Long> newTotals) {
        jdbc.batchUpdate(
            """
                insert into funnel_totals (day, step, reviewer, tag, total)
                values (
                    :day,
                    :step,
                    coalesce((select set_key from sets where set_key = :reviewer), :noReviewer),
                    case
                        when :tag = :noTag or exists (select 1 from link_tags where tag = :tag) then :tag
                        else :unknownTag
                    end,
                    :total)
                on conflict (day, step, reviewer, tag) do update set total = funnel_totals.total + excluded.total
                """,
            newTotals.entrySet()
                .stream()
                .map(entry -> parameters(entry.getKey(), entry.getValue()))
                .toArray(MapSqlParameterSource[]::new));
    }

    private static MapSqlParameterSource parameters(CountedStep counted, long total) {
        return new MapSqlParameterSource().addValue("day", counted.day())
            .addValue("step", counted.step().storedName())
            .addValue("reviewer", counted.reviewer())
            .addValue("noReviewer", CountedStep.NO_REVIEWER)
            .addValue("tag", counted.tag())
            .addValue("noTag", CountedStep.NO_TAG)
            .addValue("unknownTag", CountedStep.UNKNOWN_TAG)
            .addValue("total", total);
    }
}
