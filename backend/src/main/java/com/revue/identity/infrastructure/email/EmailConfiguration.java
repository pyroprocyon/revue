package com.revue.identity.infrastructure.email;

import com.revue.identity.application.CodeHasher;
import com.revue.identity.domain.EmailAddress;
import com.revue.identity.infrastructure.persistence.JdbcEmailDeliveryStore;
import java.time.Clock;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;

/** Turns email on when its API key is set. The one-off operator commands never send any. */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(EmailSettings.class)
class EmailConfiguration {
    private static final Duration CALL_LIMIT = Duration.ofSeconds(5);

    @Bean
    Emails emails(
        EmailSettings settings,
        @Value("${revue.site-url}") String siteUrl,
        JdbcEmailDeliveryStore deliveries,
        Clock clock,
        Environment environment) {
        if (settings.apiKey().isEmpty() || runsOneOffCommand(environment)) {
            return new EmailTurnedOff();
        }
        return new EmailQueue(
            new ResendClient(settings, CALL_LIMIT),
            deliveries,
            new NoticeAllowance(clock),
            new EmailAddress(settings.replyTo()),
            siteUrl,
            clock);
    }

    @Bean
    CodeHasher codeHasher(EmailSettings settings) {
        return new HmacCodeHasher(settings.apiKey());
    }

    private static boolean runsOneOffCommand(Environment environment) {
        return environment.getProperty("revue.account.reset-password", Boolean.class, false)
            || environment.getProperty("revue.content.publish", Boolean.class, false);
    }
}
