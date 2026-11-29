package com.revue.identity.infrastructure.persistence;

import com.revue.identity.application.AccountStudyDates;
import jakarta.persistence.EntityManager;
import java.time.LocalDate;
import java.util.UUID;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** The learner lock already loaded this account into the rating transaction's persistence context. */
@Repository
public class JpaAccountStudyDates implements AccountStudyDates {
    private final EntityManager accounts;

    public JpaAccountStudyDates(EntityManager accounts) {
        this.accounts = accounts;
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void recordStudyDay(UUID learner, LocalDate day) {
        accounts.find(AccountRow.class, learner).recordStudyDay(day);
    }
}
