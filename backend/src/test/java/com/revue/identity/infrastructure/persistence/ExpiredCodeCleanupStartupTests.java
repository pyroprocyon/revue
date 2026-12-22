package com.revue.identity.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;

class ExpiredCodeCleanupStartupTests {
    @Test
    void anUnexpectedErrorInTheStartupRunLeavesTheAppRunning() {
        try (var app = new SpringApplicationBuilder(FailingDatabase.class).web(WebApplicationType.NONE).run()) {
            assertThat(app.isRunning()).isTrue();
            verify(app.getBean(JdbcClient.class)).sql(anyString());
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"revue.account.reset-password", "revue.content.publish"})
    void theOneOffOperatorCommandsRunWithoutTheCleanup(String command) {
        try (var app = new SpringApplicationBuilder(FailingDatabase.class).web(WebApplicationType.NONE)
            .run("--" + command + "=true")) {
            assertThat(app.getBeanNamesForType(ExpiredCodeCleanup.class)).isEmpty();
        }
    }

    @Configuration(proxyBeanMethods = false)
    @Import(ExpiredCodeCleanup.class)
    static class FailingDatabase {
        @Bean
        JdbcClient jdbc() {
            var jdbc = mock(JdbcClient.class);
            when(jdbc.sql(anyString())).thenThrow(new IllegalStateException("unexpected"));
            return jdbc;
        }

        @Bean
        Clock clock() {
            return Clock.systemUTC();
        }
    }
}
