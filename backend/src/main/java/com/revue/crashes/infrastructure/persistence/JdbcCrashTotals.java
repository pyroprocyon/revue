package com.revue.crashes.infrastructure.persistence;

import com.revue.crashes.application.CrashTotals;
import com.revue.crashes.domain.CrashedPage;
import java.util.Map;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
class JdbcCrashTotals implements CrashTotals {
    private static final int SAVE_TIMEOUT_SECONDS = 5;

    private final NamedParameterJdbcTemplate jdbc;

    JdbcCrashTotals(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    @Transactional(timeout = SAVE_TIMEOUT_SECONDS)
    public void add(Map<CrashedPage, Long> newTotals) {
        jdbc.batchUpdate(
            """
                insert into page_crash_totals (day, page, build, total) values (:day, :page, :build, :total)
                on conflict (day, page, build) do update set total = page_crash_totals.total + excluded.total
                """,
            newTotals.entrySet()
                .stream()
                .map(entry -> parameters(entry.getKey(), entry.getValue()))
                .toArray(MapSqlParameterSource[]::new));
    }

    private static MapSqlParameterSource parameters(CrashedPage crashed, long total) {
        return new MapSqlParameterSource().addValue("day", crashed.day())
            .addValue("page", crashed.page())
            .addValue("build", crashed.build())
            .addValue("total", total);
    }
}
