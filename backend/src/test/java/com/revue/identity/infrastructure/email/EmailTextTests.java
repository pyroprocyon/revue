package com.revue.identity.infrastructure.email;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.identity.application.AccountEmails.Notice;
import com.revue.identity.domain.Username;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.MethodSource;

class EmailTextTests {
    static Stream<EmailText> emailsWithAcode() {
        return Stream
            .of(EmailText.verification("48210937"), EmailText.passwordReset(new Username("ana_reyes"), "48210937"));
    }

    @ParameterizedTest
    @MethodSource("emailsWithAcode")
    void codeIsSelectableAsOneNumberOnItsOwnLineAndNotInTheSubject(EmailText email) {
        assertThat(email.subject()).doesNotContainPattern("\\d");
        assertThat(email.plain().lines()).contains("48210937");
        assertThat(email.html()).contains(">4821</span><span>0937</span></p>");
        assertThat(email.html().replaceAll("<[^>]*>", "")).contains("48210937");
        assertThat(email.plain()).contains("Revue never asks you for this code");
    }

    @ParameterizedTest
    @MethodSource("emailsWithAcode")
    void lockScreenPreviewStartsWithWordsBeforeTheCode(EmailText email) {
        assertThat(email.plain().indexOf("48210937")).isGreaterThan(90);
    }

    /** The code field takes the first eight-digit number of a pasted email, and a username can also be one. */
    @Test
    void resetEmailNamesTheUsernameAfterTheCode() {
        var email = EmailText.passwordReset(new Username("20261234"), "48210937");

        assertThat(email.plain()).contains("Your username is 20261234.");
        assertThat(email.plain().indexOf("48210937")).isLessThan(email.plain().indexOf("20261234"));
        assertThat(email.html()).contains("Your username is <strong>20261234</strong>.");
    }

    @ParameterizedTest
    @EnumSource(Notice.class)
    void everyNoticeSaysWhatToDoIfSomeoneElseMadeTheChange(Notice notice) {
        var email = EmailText.notice(notice);

        assertThat(email.subject()).startsWith("Your Revue");
        assertThat(email.plain()).contains("If it wasn’t, reply to this email right away.");
        assertThat(email.html()).contains("If it wasn’t, reply to this email right away.");
    }
}
