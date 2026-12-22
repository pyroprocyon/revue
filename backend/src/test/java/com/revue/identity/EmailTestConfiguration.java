package com.revue.identity;

import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.test.context.DynamicPropertyRegistrar;

/** Turns email on, sends it to a fake service, and lets a test choose the time that the code limits use. */
@TestConfiguration(proxyBeanMethods = false)
public class EmailTestConfiguration {
    @Bean
    FakeResend fakeResend() throws IOException {
        return new FakeResend();
    }

    @Bean
    DynamicPropertyRegistrar emailSettings(FakeResend resend) {
        return registry -> {
            registry.add("revue.email.api-key", () -> FakeResend.API_KEY);
            registry.add("revue.email.api-url", resend::address);
        };
    }

    @Bean
    @Primary
    AdjustableClock adjustableClock() {
        return new AdjustableClock();
    }

    /** Runs ahead of the database, which stamps new accounts, so no account is newer than the test's time. */
    public static final class AdjustableClock extends Clock {
        private volatile Instant now = Instant.now();

        /** Gives a test its own UTC day, so neither the code limits nor the notice limits carry over. */
        public void startNextDayAtTenUtc() {
            now = now.truncatedTo(ChronoUnit.DAYS).plus(Duration.ofHours(34));
        }

        public void advance(Duration duration) {
            now = now.plus(duration);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
