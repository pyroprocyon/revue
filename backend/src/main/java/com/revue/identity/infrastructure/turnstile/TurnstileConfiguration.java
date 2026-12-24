package com.revue.identity.infrastructure.turnstile;

import com.revue.identity.application.SignupCheck;
import com.revue.identity.infrastructure.turnstile.TurnstileSettings.Mode;
import java.time.Duration;
import java.util.Optional;
import org.jspecify.annotations.Nullable;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(TurnstileSettings.class)
class TurnstileConfiguration {
    /** The page gives up after 10 seconds, and hashing can wait up to 2 after two of these tries. */
    private static final Duration TRY_LIMIT = Duration.ofMillis(1500);

    @Bean
    SignupCheck signupCheck(TurnstileSettings settings) {
        return settings.mode() == Mode.ON
            ? new TurnstileCheck(settings.siteKey(), new TurnstileClient(settings, TRY_LIMIT))
            : new TurnedOff();
    }

    private static final class TurnedOff implements SignupCheck {
        @Override
        public Optional<String> pageKey() {
            return Optional.empty();
        }

        @Override
        public void confirm(@Nullable String token) {
            // A page opened before the check was turned off still sends one.
        }
    }
}
