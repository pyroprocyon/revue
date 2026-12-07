package com.revue.identity.infrastructure;

import java.time.Duration;
import javax.sql.DataSource;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.session.jdbc.autoconfigure.JdbcSessionAutoConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.session.jdbc.JdbcIndexedSessionRepository;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionOperations;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Spring Boot's JDBC session setup backs off when the application declares any session repository, so the throttled
 * repository is added by an auto-configuration that runs after it.
 */
@AutoConfiguration(after = JdbcSessionAutoConfiguration.class)
class SessionStoreAutoConfiguration {
    private static final Duration TOUCH_INTERVAL = Duration.ofMinutes(5);

    @Bean
    @Primary
    TouchThrottlingSessionRepository touchThrottlingSessionRepository(JdbcIndexedSessionRepository sessions) {
        return new TouchThrottlingSessionRepository(sessions, TOUCH_INTERVAL);
    }

    /**
     * Spring Session otherwise runs each lookup and save in a JPA transaction, which opens a Hibernate session for work
     * that uses only JDBC. In profiling, the lookup's begin and commit alone took 4.5% of request CPU. Spring Session
     * injects this bean by name, and as a non-default candidate it leaves Spring Boot's own transaction template in
     * place.
     */
    @Bean(defaultCandidate = false)
    TransactionOperations springSessionTransactionOperations(
        DataSource dataSource,
        PlatformTransactionManager transactionManager) {
        return new SessionTransactions(
            separateTransaction(new DataSourceTransactionManager(dataSource)),
            separateTransaction(transactionManager));
    }

    private static TransactionTemplate separateTransaction(PlatformTransactionManager transactionManager) {
        var transactions = new TransactionTemplate(transactionManager);
        transactions.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        return transactions;
    }
}
