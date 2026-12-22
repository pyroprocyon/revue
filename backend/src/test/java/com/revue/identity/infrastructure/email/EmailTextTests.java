package com.revue.identity.infrastructure.email;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.identity.application.AccountEmails.Notice;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

class EmailTextTests {
    @Test
    void codeIsSelectableAsOneNumberOnItsOwnLineAndNotInTheSubject() {
        var email = EmailText.verification("48210937");

        assertThat(email.subject()).doesNotContainPattern("\\d");
        assertThat(email.plain().lines()).contains("48210937");
        assertThat(email.html()).contains(">4821</span><span>0937</span></p>");
        assertThat(email.html().replaceAll("<[^>]*>", "")).contains("48210937");
        assertThat(email.plain()).contains("Revue never asks you for this code");
    }

    @Test
    void lockScreenPreviewStartsWithWordsBeforeTheCode() {
        var email = EmailText.verification("48210937");

        assertThat(email.plain().indexOf("48210937")).isGreaterThan(100);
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
