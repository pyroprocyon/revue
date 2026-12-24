package com.revue;

import static org.awaitility.Awaitility.await;

import com.revue.identity.AccountFixtures;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.boot.flyway.autoconfigure.FlywayConnectionDetails;
import org.springframework.boot.flyway.autoconfigure.FlywayMigrationStrategy;
import org.springframework.boot.jdbc.autoconfigure.JdbcConnectionDetails;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.context.DynamicPropertyRegistrar;
import org.testcontainers.containers.wait.strategy.AbstractWaitStrategy;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.containers.wait.strategy.WaitAllStrategy;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Gives each Spring test context its own new database on a real PostgreSQL in Docker, so Flyway runs the real
 * migrations against the same version as local development. Keep this image tag in step with compose.yaml.
 */
@TestConfiguration(proxyBeanMethods = false)
public class TestcontainersConfiguration {

    // PostgreSQL logs this once for the setup server and again for the real one, the check Testcontainers makes.
    private static final String SERVER_READY = ".*database system is ready to accept connections.*\\s";
    private static final int SERVER_READY_LINES = 2;

    // Docker Desktop on WSL sometimes never opens a container's forwarded host port: its log showed "failed to expose
    // port: ... address already in use" for a host port already taken in WSL, and the start timed out after a minute
    // although PostgreSQL was ready within two seconds. With a container per test context, 16 starts per run, 9 of 15
    // pre-push runs on 2026-12-10 hit a timeout like it. One shared server needs one start, Docker gives a retried
    // container a new host port, and Ryuk removes the server when the test JVM exits.
    private static final PostgreSQLContainer SERVER = newServer();
    private static final AtomicInteger CREATED_DATABASES = new AtomicInteger();
    private static RuntimeException serverStartFailure;

    @Bean
    DynamicPropertyRegistrar pilotInvite() {
        return registry -> registry.add("revue.signup.invite-code", () -> AccountFixtures.PILOT_INVITE_CODE);
    }

    @Bean
    FlywayMigrationStrategy migrateWithRoomForEveryTestLearner() {
        return flyway -> {
            flyway.migrate();
            new JdbcTemplate(flyway.getConfiguration().getDataSource())
                .update("update signup_settings set account_cap = 1000000");
        };
    }

    static PostgreSQLContainer newServer() {
        return new PostgreSQLContainer(DockerImageName.parse("postgres:18.6")).withStartupAttempts(2)
            .waitingFor(
                // Docker Desktop can open the forwarded host port after that log line. On 2026-12-09, with browser
                // tests running alongside, Flyway's first connection was refused, so also wait until the host port
                // accepts.
                new WaitAllStrategy().withStrategy(Wait.forLogMessage(SERVER_READY, SERVER_READY_LINES))
                    .withStrategy(new HostPortAccepts())
                    .withStartupTimeout(Duration.ofMinutes(1)));
    }

    // A failed start removes its container, so without this every later test context would spend up to two more minutes
    // retrying a Docker problem that already failed the run.
    private static void startServer() {
        if (serverStartFailure != null) {
            throw new IllegalStateException("The shared test database failed to start earlier", serverStartFailure);
        }
        try {
            SERVER.start();
        } catch (RuntimeException failure) {
            serverStartFailure = failure;
            throw failure;
        }
    }

    @Bean
    TestDatabase testDatabase() {
        startServer();
        var name = "context_" + CREATED_DATABASES.incrementAndGet();
        var defaultDatabase = new DriverManagerDataSource(
            SERVER.getJdbcUrl(),
            SERVER.getUsername(),
            SERVER.getPassword());
        new JdbcTemplate(defaultDatabase).execute("CREATE DATABASE " + name);
        return new TestDatabase(SERVER, name);
    }

    /**
     * The new database that one test context uses, on the PostgreSQL server that all test contexts share. Flyway gets
     * its own connections to it rather than the application's pool, which some tests shrink to one connection.
     */
    public record TestDatabase(
        PostgreSQLContainer server,
        String name) implements JdbcConnectionDetails, FlywayConnectionDetails {

        @Override
        public String getDriverClassName() {
            return server.getDriverClassName();
        }

        @Override
        public String getJdbcUrl() {
            return "jdbc:postgresql://%s:%d/%s"
                .formatted(server.getHost(), server.getMappedPort(PostgreSQLContainer.POSTGRESQL_PORT), name);
        }

        @Override
        public String getUsername() {
            return server.getUsername();
        }

        @Override
        public String getPassword() {
            return server.getPassword();
        }
    }

    // Wait.forListeningPort() also checks inside the container through docker exec. On 2026-12-10 that wait used its
    // whole minute although PostgreSQL was ready within two seconds, so this checks only the host port.
    private static final class HostPortAccepts extends AbstractWaitStrategy {

        private static final int CONNECT_TIMEOUT_MILLIS = 1_000;
        private static final Duration RETRY_DELAY = Duration.ofMillis(200);

        @Override
        protected void waitUntilReady() {
            var port = new InetSocketAddress(
                waitStrategyTarget.getHost(),
                waitStrategyTarget.getMappedPort(PostgreSQLContainer.POSTGRESQL_PORT));
            await("the test database at " + port).atMost(startupTimeout)
                .pollInterval(RETRY_DELAY)
                .until(() -> accepts(port));
        }

        private static boolean accepts(InetSocketAddress port) {
            try (var socket = new Socket()) {
                socket.connect(port, CONNECT_TIMEOUT_MILLIS);
                return true;
            } catch (IOException _) {
                return false;
            }
        }
    }
}
