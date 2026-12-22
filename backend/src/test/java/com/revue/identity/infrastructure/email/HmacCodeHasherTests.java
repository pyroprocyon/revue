package com.revue.identity.infrastructure.email;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;
import org.junit.jupiter.api.Test;

class HmacCodeHasherTests {
    private static final UUID CHALLENGE = UUID.fromString("00000000-0000-0000-0000-000000000001");
    private static final String CODE = "48210937";

    @Test
    void hashFitsItsColumnAndDependsOnTheKeyTheChallengeAndTheCode() {
        String hash = new HmacCodeHasher("one key").hash(CHALLENGE, CODE);

        assertThat(hash).matches("[0-9a-f]{64}").isEqualTo(new HmacCodeHasher("one key").hash(CHALLENGE, CODE));
        assertThat(new HmacCodeHasher("another key").hash(CHALLENGE, CODE)).isNotEqualTo(hash);
        assertThat(new HmacCodeHasher("one key").hash(UUID.randomUUID(), CODE)).isNotEqualTo(hash);
        assertThat(new HmacCodeHasher("one key").hash(CHALLENGE, "48210938")).isNotEqualTo(hash);
    }
}
