package com.revue.identity.infrastructure.email;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import com.revue.identity.application.AccountEmails;
import com.revue.identity.infrastructure.persistence.JdbcEmailDeliveryStore;
import java.time.Clock;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

class EmailConfigurationTests {
    private final ApplicationContextRunner app = new ApplicationContextRunner()
        .withUserConfiguration(EmailConfiguration.class)
        .withBean(JdbcEmailDeliveryStore.class, () -> mock(JdbcEmailDeliveryStore.class))
        .withBean(Clock.class, Clock::systemUTC)
        .withPropertyValues(
            "revue.email.api-url=http://127.0.0.1:9",
            "revue.email.from=Revue <account@example.com>",
            "revue.email.reply-to=help@example.com");

    @Test
    void emailIsOnOnlyWithAkey() {
        app.withPropertyValues("revue.email.api-key=synthetic")
            .run(context -> assertThat(context.getBean(AccountEmails.class).available()).isTrue());
        app.withPropertyValues("revue.email.api-key= ")
            .run(context -> assertThat(context.getBean(AccountEmails.class).available()).isFalse());
    }

    @ParameterizedTest
    @ValueSource(strings = {"revue.account.reset-password", "revue.content.publish"})
    void theOneOffOperatorCommandsRunWithoutTheSender(String command) {
        app.withPropertyValues("revue.email.api-key=synthetic", command + "=true")
            .run(context -> assertThat(context.getBean(AccountEmails.class)).isInstanceOf(EmailTurnedOff.class));
    }
}
