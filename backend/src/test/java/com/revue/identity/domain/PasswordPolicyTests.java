package com.revue.identity.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;
import static org.assertj.core.api.Assertions.assertThatNoException;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class PasswordPolicyTests {
    private static final Username LEARNER = new Username("juan_delacruz");
    private static final String TOO_COMMON = "That password is too common. Add a word or two.";
    private static final String WRONG_LENGTH = "Use a password of 8–64 characters";

    @ParameterizedTest
    @ValueSource(strings = {"kanji-ok", "kanji 語 😀", "2 kanji 7", "+63 baon", "juan_delacruz ako", "password ng lola"})
    void uncommonPasswordsNeedNoOtherKindOfCharacter(String password) {
        assertThatNoException().isThrownBy(() -> PasswordPolicy.validateNew(LEARNER, password));
    }

    @Test
    void newPasswordsTakeEightToSixtyFourCharactersHoweverManyBytesEachUses() {
        assertThatNoException().isThrownBy(() -> PasswordPolicy.validateNew(LEARNER, "😀kanjii7"));
        assertThatNoException().isThrownBy(() -> PasswordPolicy.validateNew(LEARNER, "kanji" + "😀".repeat(59)));
        for (String password : List.of("😀kanjii", "kanji" + "😀".repeat(60), "\ud800kanjii7")) {
            assertRefused(password, WRONG_LENGTH);
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"01152004", "01/15/2004", "2004-01-15", "0917 123 4567", " 01152004 ", "12345678"})
    void numbersAloneAreRefusedEvenWithSeparators(String password) {
        assertRefused(password, "Numbers alone are easy to guess. Add a word.");
    }

    @ParameterizedTest
    @ValueSource(strings = {"password123", "PassWord123", "mahalkita", "MAHALKITA", "#1stunna", "#1Stunna", "revuetayo",
        "RevueTayo", "aaaaaaaa", "hahahaha", "HAhahaHA", "abcabcabc", "kanjii7kanjii7", "juan_delacruz",
        "Juan_DelaCruz"})
    void passwordsThatAreGuessedFirstAreRefusedInAnyLetterCase(String password) {
        assertRefused(password, TOO_COMMON);
    }

    @Test
    void everyLineOfTheShippedListIsRefused() throws IOException {
        List<String> shipped = shippedList();

        assertThat(shipped.stream().distinct().count()).isEqualTo(shipped.size()).isEqualTo(46_483);
        assertThat(shipped.stream().filter(line -> !line.equals(line.toLowerCase(Locale.ROOT)))).isEmpty();
        assertThat(shipped.stream().filter(line -> line.codePointCount(0, line.length()) < 8)).isEmpty();
        assertThat(shipped.stream().filter(PasswordPolicyTests::isAccepted)).isEmpty();
    }

    private static boolean isAccepted(String password) {
        try {
            PasswordPolicy.validateNew(LEARNER, password);
            return true;
        } catch (IllegalArgumentException _) {
            return false;
        }
    }

    @Test
    void passwordsFromBeforeTheEightCharacterRuleStillWork() {
        for (String password : List.of("kanjii", "123456", "password", "a".repeat(64))) {
            assertThatNoException().isThrownBy(() -> PasswordPolicy.validateExisting(password));
        }
        for (String password : List.of("five!", "a".repeat(65))) {
            assertThatIllegalArgumentException().isThrownBy(() -> PasswordPolicy.validateExisting(password));
        }
    }

    private static void assertRefused(String password, String reason) {
        assertThatIllegalArgumentException().isThrownBy(() -> PasswordPolicy.validateNew(LEARNER, password))
            .withMessage(reason);
    }

    private static List<String> shippedList() throws IOException {
        var resource = Objects
            .requireNonNull(PasswordPolicyTests.class.getResourceAsStream("/passwords/common-passwords.txt"));
        try (var lines = new BufferedReader(new InputStreamReader(resource, StandardCharsets.UTF_8))) {
            return lines.lines().toList();
        }
    }
}
