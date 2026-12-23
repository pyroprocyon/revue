package com.revue.identity.domain;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class AccountNameTests {
    @Test
    void atSignTellsAnEmailFromAusername() {
        assertThat(AccountName.typed(" Ana_Reyes ")).isEqualTo(AccountName.of(new Username("ana_reyes")));
        assertThat(AccountName.typed("Ana@Example.com"))
            .isEqualTo(new AccountName(null, new EmailAddress("ana@example.com")));
    }

    @Test
    void differentWaysToTypeOneNameShareOneValue() {
        assertThat(AccountName.typed(" Ana_Reyes ").value()).contains("ana_reyes");
        assertThat(AccountName.typed(" Ana@Example.com ").value()).contains("ana@example.com");
        assertThat(AccountName.typed("ana@example").value()).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "  ", "an", "not a name", "ana@", "@example.com", "ana@example", "añá"})
    void textThatIsNeitherMatchesNobody(String text) {
        assertThat(AccountName.typed(text)).isEqualTo(new AccountName(null, null));
    }

    @Test
    void textRepresentationHoldsNoName() {
        assertThat(AccountName.typed("ana_reyes").toString()).doesNotContain("ana_reyes");
        assertThat(AccountName.typed("ana@example.com").toString()).doesNotContain("ana@example.com");
    }
}
