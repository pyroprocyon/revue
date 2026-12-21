package com.revue.reviews.infrastructure.persistence;

import com.revue.reviews.application.LearnerStudyData;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Deletes in foreign-key order: review logs and schedules restrict their cards, and cards restrict their deck. */
@Repository
class JdbcLearnerStudyData implements LearnerStudyData {
    private final JdbcTemplate jdbc;

    JdbcLearnerStudyData(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void erase(UUID learner) {
        jdbc.update("delete from review_logs where user_id = ?", learner);
        jdbc.update("delete from schedules where user_id = ?", learner);
        jdbc.update("delete from cards where deck_id in (select id from decks where owner_id = ?)", learner);
        jdbc.update("delete from decks where owner_id = ?", learner);
        jdbc.update("delete from saved_sets where user_id = ?", learner);
    }
}
