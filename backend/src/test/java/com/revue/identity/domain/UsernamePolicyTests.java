package com.revue.identity.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class UsernamePolicyTests {
    @Test
    void usernamesHaveOneCaseInsensitiveAsciiKey() {
        assertThat(new Username("  Kanji_Student  ").value()).isEqualTo("kanji_student");
        for (String invalid : new String[] {"ab", "a".repeat(33), "two words", "Kanji", "a@example.com"}) {
            assertThatIllegalArgumentException().isThrownBy(() -> new Username(invalid));
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"revue", "Revue_PH", "revuetayo", "revue-support", " ADMIN ", "support", "help", "official",
        "scout"})
    void namesThatPassForRevueAreReserved(String name) {
        assertThat(new Username(name).isReserved()).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"ana_reyes", "my_revue", "review", "admin2", "helpful", "scout_ana", "unofficial"})
    void namesThatOnlyResembleAreservedOneStayFree(String name) {
        assertThat(new Username(name).isReserved()).isFalse();
    }

    @Test
    void usernameAccountsNeedNoEmailAndNeverExpireAsUnverifiedRegistrations() {
        Instant now = Instant.parse("2026-11-09T00:00:00Z");
        Account account = Account.registerUsername(UUID.randomUUID(), new Username("kanji_student"), null, now);
        assertThat(account.email()).isNull();
        assertThat(account.emailVerifiedAt()).isNull();
        assertThat(account.accessAt(now.plus(Duration.ofDays(30)))).isEqualTo(Account.Access.ACTIVE);
        assertThat(account.purgeEligibleAt(now.plus(Duration.ofDays(30)))).isFalse();
        Account scheduled = account.scheduleDeletion(UUID.randomUUID(), now);
        assertThat(scheduled.username()).isEqualTo(account.username());
        assertThat(scheduled.cancelDeletion(scheduled.deletion().id(), 1, now.plusSeconds(1)).username())
            .isEqualTo(account.username());
    }
}
