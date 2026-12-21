package com.revue.identity.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.TestcontainersConfiguration;
import jakarta.persistence.EntityManagerFactory;
import org.assertj.core.api.InstanceOfAssertFactories;
import org.hibernate.LockMode;
import org.hibernate.engine.spi.SessionFactoryImplementor;
import org.hibernate.persister.entity.AbstractEntityPersister;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.annotation.DirtiesContext.ClassMode;
import org.springframework.test.util.ReflectionTestUtils;

/** The rating warm-up builds the same lock plan, so it is off here. */
@SpringBootTest(properties = "revue.rating.warm-up=false")
@Import(TestcontainersConfiguration.class)
@DirtiesContext(classMode = ClassMode.BEFORE_CLASS)
class AccountLockWarmUpTests {
    @Autowired
    private EntityManagerFactory entityManagerFactory;

    @Test
    void theLearnerLockPlanIsBuiltBeforeTheFirstRequest() {
        var accounts = (AbstractEntityPersister) entityManagerFactory.unwrap(SessionFactoryImplementor.class)
            .getMappingMetamodel()
            .getEntityDescriptor(AccountRow.class);
        // Hibernate exposes no getter for the load plans it has built.
        assertThat(ReflectionTestUtils.getField(accounts.getSingleIdLoader(), "selectByLockMode"))
            .asInstanceOf(InstanceOfAssertFactories.map(LockMode.class, Object.class))
            .containsKey(LockMode.PESSIMISTIC_WRITE);
    }
}
