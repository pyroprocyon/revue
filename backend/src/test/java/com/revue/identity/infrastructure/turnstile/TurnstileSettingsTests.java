package com.revue.identity.infrastructure.turnstile;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.identity.FakeTurnstile;
import com.revue.identity.application.SignupCheck;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

/** Reads the real properties files. The settings below are the environment variables that Render sets. */
class TurnstileSettingsTests {
    private static final String PRODUCTION = "spring.profiles.active=prod";
    private static final String ON = "REVUE_SIGNUP_CHECK=on";
    private static final String SITE_KEY = "REVUE_TURNSTILE_SITE_KEY=0x4AAAAAAA-made-up-site-key";
    private static final String SECRET_KEY = "REVUE_TURNSTILE_SECRET_KEY=0x4AAAAAAA-made-up-secret-key";

    private final ApplicationContextRunner app = new ApplicationContextRunner()
        .withInitializer(new ConfigDataApplicationContextInitializer())
        .withUserConfiguration(TurnstileConfiguration.class);

    @Test
    void checkIsOffEverywhereByDefaultEvenWithBothKeys() {
        app.run(context -> assertThat(context.getBean(SignupCheck.class).pageKey()).isEmpty());
        app.withPropertyValues(PRODUCTION, SITE_KEY, SECRET_KEY)
            .run(context -> assertThat(context.getBean(SignupCheck.class).pageKey()).isEmpty());
    }

    @Test
    void renderTurnsItOnWithBothKeys() {
        app.withPropertyValues(PRODUCTION, ON, SITE_KEY, SECRET_KEY).run(context -> {
            assertThat(context.getBean(SignupCheck.class).pageKey()).contains("0x4AAAAAAA-made-up-site-key");
            assertThat(context.getBean(TurnstileSettings.class).verifyUrl())
                .hasToString("https://challenges.cloudflare.com/turnstile/v0/siteverify");
            assertThat(context.getBean(TurnstileSettings.class).toString()).doesNotContain("made-up");
        });
    }

    @Test
    void missingOrBlankKeyStopsTheStart() {
        app.withPropertyValues(ON).run(context -> assertThat(context).hasFailed());
        app.withPropertyValues(ON, SITE_KEY).run(context -> assertThat(context).hasFailed());
        app.withPropertyValues(ON, SECRET_KEY).run(context -> assertThat(context).hasFailed());
        app.withPropertyValues(ON, SITE_KEY, "REVUE_TURNSTILE_SECRET_KEY=  ")
            .run(context -> assertThat(context).hasFailed());
    }

    @ParameterizedTest
    @ValueSource(strings = {"REVUE_SIGNUP_CHECK=onn", "REVUE_SIGNUP_CHECK="})
    void wrongValueStopsTheStart(String setting) {
        app.withPropertyValues(setting, SITE_KEY, SECRET_KEY).run(context -> assertThat(context).hasFailed());
    }

    @Test
    void testSecretStopsTheStartOnlyInProduction() {
        String testSecret = "REVUE_TURNSTILE_SECRET_KEY=" + FakeTurnstile.SECRET_KEY;
        app.withPropertyValues(PRODUCTION, ON, SITE_KEY, testSecret).run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure()).rootCause()
                .hasMessageContaining("test secrets")
                .hasMessageNotContaining(FakeTurnstile.SECRET_KEY);
        });
        app.withPropertyValues(ON, SITE_KEY, testSecret).run(context -> assertThat(context).hasNotFailed());
    }
}
