package com.revue;

import static org.assertj.core.api.Assertions.assertThat;

import com.zaxxer.hikari.HikariDataSource;
import jakarta.persistence.EntityManagerFactory;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import javax.sql.DataSource;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.scheduling.config.CronTask;
import org.springframework.scheduling.config.ScheduledTask;
import org.springframework.scheduling.config.ScheduledTaskHolder;
import org.springframework.scheduling.support.SimpleTriggerContext;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.session.jdbc.JdbcIndexedSessionRepository;
import org.springframework.session.web.http.CookieSerializer;
import org.springframework.session.web.http.CookieSerializer.CookieValue;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionOperations;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Session and connection settings from plan section 3. A misspelled property is ignored without an error, so these
 * tests read each value back from the running beans.
 *
 * <p>They run a real server. Spring Boot builds the session cookie settings from {@code
 * server.servlet.session.cookie.*} only when it starts an embedded web server. In a mock environment, Spring Session
 * copies the mock servlet container's defaults instead, which have no HttpOnly, SameSite or Max-Age, so a mock test
 * would check a cookie production never sends.
 */
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT)
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class SessionAndPoolSettingsTests {

    @Autowired
    private JdbcIndexedSessionRepository sessions;

    @Autowired
    private CookieSerializer cookieSerializer;

    @Autowired
    private DataSource dataSource;

    @Autowired
    private List<ScheduledTaskHolder> scheduledTaskHolders;

    @Autowired
    @Qualifier("springSessionTransactionOperations")
    private TransactionOperations sessionTransactions;

    @Autowired
    private TransactionOperations transactionTemplate;

    @Autowired
    private PlatformTransactionManager transactionManager;

    @Autowired
    private EntityManagerFactory entityManagerFactory;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private SessionRepository<?> primarySessions;

    @Test
    void sessionWorkOutsideTransactionsOpensNoHibernateSession() {
        // Spring Session exposes no getter for the transactions it runs in.
        assertThat(ReflectionTestUtils.getField(sessions, "transactionOperations")).isSameAs(sessionTransactions);

        Boolean hibernateSessionBound = sessionTransactions
            .execute(status -> TransactionSynchronizationManager.hasResource(entityManagerFactory));
        assertThat(hibernateSessionBound).isFalse();
    }

    @Test
    void anExpiredSessionIsDeletedWhenItIsLookedUp() {
        String id = savedSession(primarySessions);
        jdbc.update(
            "update spring_session set last_access_time = ? where session_id = ?",
            Instant.now().minus(Duration.ofDays(31)).toEpochMilli(),
            id);

        assertThat(primarySessions.findById(id)).isNull();
        assertThat(jdbc.queryForObject("select count(*) from spring_session where session_id = ?", Integer.class, id))
            .isZero();
    }

    @Test
    void theAppKeepsSpringBootsTransactionTemplate() {
        assertThat(transactionTemplate).isNotSameAs(sessionTransactions);
    }

    @Test
    void sessionWorkInsideTransactionsLeavesTheirRollbackIntact() {
        UUID id = UUID.randomUUID();
        new TransactionTemplate(transactionManager).executeWithoutResult(status -> {
            jdbc.update(
                """
                    insert into users (id, username, password_hash, created_at, credential_version, credential_reset_required)
                    values (?, ?, '{test}encoded', now(), 0, false)
                    """,
                id,
                "session_" + id.toString().substring(0, 8));
            assertThat(sessions.findById("missing")).isNull();
            status.setRollbackOnly();
        });

        assertThat(jdbc.queryForObject("select count(*) from users where id = ?", Integer.class, id)).isZero();
    }

    @Test
    void theSessionEndsAfterThirtyIdleDays() {
        Session session = sessions.createSession();

        assertThat(session.getMaxInactiveInterval()).isEqualTo(Duration.ofDays(30));
    }

    @Test
    void theSessionCookieLastsThirtyDaysAndScriptsCannotReadIt() {
        String cookie = writeSessionCookie(cookieSerializer);

        // Local development runs over plain HTTP, where a Secure cookie would never come back.
        assertThat(cookie).contains("Max-Age=2592000", "HttpOnly", "SameSite=Lax").doesNotContain("Secure");
    }

    @Test
    void expiredSessionsAreDeletedDailyAtNoonManilaTime() {
        // Spring Session's own cleanup would run every minute. With it off, the session repository
        // starts no scheduler of its own. Spring Session offers no public way to check this, so if
        // an upgrade renames the field, recheck that `spring.session.jdbc.cleanup-cron=-` still works.
        assertThat(ReflectionTestUtils.getField(sessions, "taskScheduler")).isNull();

        List<CronTask> cronTasks = scheduledTaskHolders.stream()
            .flatMap(holder -> holder.getScheduledTasks().stream())
            .map(ScheduledTask::getTask)
            .filter(CronTask.class::isInstance)
            .map(CronTask.class::cast)
            .toList();
        assertThat(cronTasks).extracting(CronTask::getExpression)
            .containsExactlyInAnyOrder("0 0 12 * * *", "0 1 12 * * *", "0 2 12 * * *", "0 3 12 * * *", "0 4 12 * * *");
        var sessionTask = cronTasks.stream()
            .filter(task -> task.getExpression().equals("0 0 12 * * *"))
            .findFirst()
            .orElseThrow();

        // 11:00 in Manila (UTC+8, no daylight saving) is 03:00 UTC; noon there is 04:00 UTC.
        Clock elevenInManila = Clock.fixed(Instant.parse("2026-11-06T03:00:00Z"), ZoneOffset.UTC);
        Instant nextRun = sessionTask.getTrigger().nextExecution(new SimpleTriggerContext(elevenInManila));
        assertThat(nextRun).isEqualTo(Instant.parse("2026-11-06T04:00:00Z"));
    }

    @Test
    void theConnectionPoolStaysSmallAndClosesIdleConnectionsBeforeTheDatabasePauses() throws Exception {
        HikariDataSource pool = dataSource.unwrap(HikariDataSource.class);

        assertThat(pool.getMaximumPoolSize()).isEqualTo(5);
        assertThat(pool.getMinimumIdle()).isZero();
        assertThat(pool.getIdleTimeout()).isEqualTo(Duration.ofMinutes(4).toMillis());
        assertThat(pool.getKeepaliveTime()).isZero();
    }

    private static <S extends Session> String savedSession(SessionRepository<S> sessions) {
        S session = sessions.createSession();
        sessions.save(session);
        return session.getId();
    }

    /** Returns the Set-Cookie header the session cookie serializer writes for a plain HTTP request. */
    static String writeSessionCookie(CookieSerializer serializer) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        MockHttpServletResponse response = new MockHttpServletResponse();
        serializer.writeCookieValue(new CookieValue(request, response, "test-session-id"));
        return response.getHeader(HttpHeaders.SET_COOKIE);
    }
}
