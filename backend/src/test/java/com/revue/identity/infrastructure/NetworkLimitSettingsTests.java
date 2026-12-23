package com.revue.identity.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.identity.infrastructure.NetworkLimitSettings.Mode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;

/** Reads the real properties files. The settings below are the environment variables that Render sets. */
class NetworkLimitSettingsTests {
    private static final String PRODUCTION = "spring.profiles.active=prod";

    private final ApplicationContextRunner app = new ApplicationContextRunner()
        .withInitializer(new ConfigDataApplicationContextInitializer())
        .withUserConfiguration(Settings.class);

    @Test
    void limitsAreOffOutsideProductionAndOnlyObserveInIt() {
        app.run(
            context -> assertThat(context.getBean(NetworkLimitSettings.class))
                .isEqualTo(new NetworkLimitSettings(Mode.OFF, 1, null)));
        app.withPropertyValues(PRODUCTION)
            .run(
                context -> assertThat(context.getBean(NetworkLimitSettings.class))
                    .isEqualTo(new NetworkLimitSettings(Mode.OBSERVE, 1, "CF-Connecting-IP")));
    }

    @Test
    void renderCanChangeTheModeAndTheScale() {
        app.withPropertyValues(PRODUCTION, "REVUE_NETWORK_LIMITS=enforce", "REVUE_NETWORK_LIMITS_SCALE=10")
            .run(
                context -> assertThat(context.getBean(NetworkLimitSettings.class))
                    .isEqualTo(new NetworkLimitSettings(Mode.ENFORCE, 10, "CF-Connecting-IP")));
        app.withPropertyValues(PRODUCTION, "REVUE_NETWORK_LIMITS=off")
            .run(context -> assertThat(context.getBean(NetworkLimitSettings.class).mode()).isEqualTo(Mode.OFF));
    }

    @ParameterizedTest
    @ValueSource(strings = {"REVUE_NETWORK_LIMITS=enforced", "REVUE_NETWORK_LIMITS=", "REVUE_NETWORK_LIMITS_SCALE=0",
        "REVUE_NETWORK_LIMITS_SCALE=11", "REVUE_NETWORK_LIMITS_SCALE=1.5", "REVUE_NETWORK_LIMITS_SCALE="})
    void wrongValueStopsTheStart(String setting) {
        app.withPropertyValues(PRODUCTION, setting).run(context -> assertThat(context).hasFailed());
    }

    @Test
    void limitsWithoutAheaderToReadStopTheStart() {
        app.withPropertyValues("REVUE_NETWORK_LIMITS=observe").run(context -> assertThat(context).hasFailed());
    }

    @Configuration(proxyBeanMethods = false)
    @EnableConfigurationProperties(NetworkLimitSettings.class)
    static class Settings {
    }
}
