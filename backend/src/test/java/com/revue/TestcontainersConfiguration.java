package com.revue;

import com.revue.identity.AccountFixtures;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.springframework.test.context.DynamicPropertyRegistrar;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Starts a real PostgreSQL in Docker for tests. {@code @ServiceConnection} points Spring Boot's datasource at it, so
 * Flyway runs the real migrations against the same version as local development. Keep this image tag in step with
 * compose.yaml.
 */
@TestConfiguration(proxyBeanMethods = false)
public class TestcontainersConfiguration {

    @Bean
    DynamicPropertyRegistrar pilotInvite() {
        return registry -> registry.add("revue.signup.invite-code", () -> AccountFixtures.PILOT_INVITE_CODE);
    }

    @Bean
    @ServiceConnection
    PostgreSQLContainer postgresContainer() {
        return new PostgreSQLContainer(DockerImageName.parse("postgres:18.6"));
    }
}
