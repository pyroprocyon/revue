package com.revue.identity.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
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

class AccountPurgeJobStartupTests {
    @Test
    void anUnexpectedErrorInTheStartupRunLeavesTheAppRunning() {
        try (var app = new SpringApplicationBuilder(FailingPurge.class).web(WebApplicationType.NONE).run()) {
            assertThat(app.isRunning()).isTrue();
            verify(app.getBean(JdbcAccountPurgeStore.class)).overdue(any(), any(), anyInt());
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"revue.account.reset-password", "revue.content.publish"})
    void theOneOffOperatorCommandsRunWithoutThePurge(String command) {
        try (var app = new SpringApplicationBuilder(FailingPurge.class).web(WebApplicationType.NONE)
            .run("--" + command + "=true")) {
            assertThat(app.getBeanNamesForType(AccountPurgeJob.class)).isEmpty();
        }
    }

    @Configuration(proxyBeanMethods = false)
    @Import(AccountPurgeJob.class)
    static class FailingPurge {
        @Bean
        JdbcAccountPurgeStore store() {
            var store = mock(JdbcAccountPurgeStore.class);
            when(store.overdue(any(), any(), anyInt())).thenThrow(new IllegalStateException("unexpected"));
            return store;
        }

        @Bean
        Clock clock() {
            return Clock.systemUTC();
        }
    }
}
