package com.revue.identity.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assumptions.assumeFalse;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

/** Stored hashes must work through a release that adds libsodium and through a rollback that removes it. */
class SodiumPasswordEncoderTests {
    private final PasswordEncoder spring = new Argon2PasswordEncoder(16, 32, 1, 19456, 2);
    private PasswordEncoder sodium;

    @BeforeEach
    void loadLibsodium() {
        var loaded = SodiumPasswordEncoder.load(19456, 2);
        boolean mayBeMissing = System.getenv("CI") == null;
        assumeFalse(loaded.isEmpty() && mayBeMissing, "libsodium is not installed on this machine");
        sodium = loaded.orElseThrow();
    }

    @ParameterizedTest
    @ValueSource(strings = {"sampaguita 7", " spaces kept ", "Niño’s ₱50 baon", "🌺🌺🌺🌺🌺🌺"})
    void eitherEncoderVerifiesTheOthersHash(String password) {
        assertThat(sodium.matches(password, spring.encode(password))).isTrue();
        assertThat(spring.matches(password, sodium.encode(password))).isTrue();
    }

    @Test
    void otherPasswordsAreRefused() {
        String stored = spring.encode("sampaguita 7");

        assertThat(sodium.matches("sampaguita 8", stored)).isFalse();
        assertThat(sodium.matches("sampaguita 7 ", stored)).isFalse();
        assertThat(sodium.matches("", stored)).isFalse();
    }

    @Test
    void damagedStoredHashesAreRefused() {
        String stored = spring.encode("sampaguita 7");

        assertThat(sodium.matches("sampaguita 7", "$argon2id$v=19$m=19456,t=2,p=1$bad")).isFalse();
        assertThat(sodium.matches("sampaguita 7", stored.substring(0, stored.length() - 1))).isFalse();
    }

    @Test
    void newHashesKeepTheStoredFormatAndSettings() {
        String first = sodium.encode("sampaguita 7");

        assertThat(first).startsWith("$argon2id$v=19$m=19456,t=2,p=1$").hasSameSizeAs(spring.encode("sampaguita 7"));
        assertThat(sodium.encode("sampaguita 7")).isNotEqualTo(first);
    }
}
