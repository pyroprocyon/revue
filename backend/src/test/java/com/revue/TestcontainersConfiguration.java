package com.revue;

import static org.awaitility.Awaitility.await;

import com.revue.identity.AccountFixtures;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.time.Duration;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.springframework.test.context.DynamicPropertyRegistrar;
import org.testcontainers.containers.wait.strategy.AbstractWaitStrategy;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.containers.wait.strategy.WaitAllStrategy;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Starts a real PostgreSQL in Docker for tests. {@code @ServiceConnection} points Spring Boot's datasource at it, so
 * Flyway runs the real migrations against the same version as local development. Keep this image tag in step with
 * compose.yaml.
 */
@TestConfiguration(proxyBeanMethods = false)
public class TestcontainersConfiguration {

    // PostgreSQL logs this once for the setup server and again for the real one, the check Testcontainers makes.
    private static final String SERVER_READY = ".*database system is ready to accept connections.*\\s";
    private static final int SERVER_READY_LINES = 2;

    @Bean
    DynamicPropertyRegistrar pilotInvite() {
        return registry -> registry.add("revue.signup.invite-code", () -> AccountFixtures.PILOT_INVITE_CODE);
    }

    @Bean
    @ServiceConnection
    PostgreSQLContainer postgresContainer() {
        // Docker Desktop can open the forwarded host port after that log line. On 2026-12-09, with browser tests
        // running alongside, Flyway's first connection was refused, so also wait until the host port accepts.
        return new PostgreSQLContainer(DockerImageName.parse("postgres:18.6")).waitingFor(
            new WaitAllStrategy().withStrategy(Wait.forLogMessage(SERVER_READY, SERVER_READY_LINES))
                .withStrategy(new HostPortAccepts())
                .withStartupTimeout(Duration.ofMinutes(1)));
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
