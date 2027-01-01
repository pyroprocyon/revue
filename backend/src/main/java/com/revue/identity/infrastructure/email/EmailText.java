package com.revue.identity.infrastructure.email;

import com.revue.identity.application.AccountEmails.Notice;
import com.revue.identity.application.MaintainerEmails.Part;
import com.revue.identity.domain.Username;
import java.util.List;
import java.util.stream.Collectors;
import org.springframework.web.util.HtmlUtils;

/** The words of one email. The code stays out of the subject, so a lock screen is less likely to show it. */
record EmailText(String subject, String html, String plain) {
    private static final int DIGITS_BEFORE_THE_GAP = 4;
    private static final String CODE_SAFETY = "Revue never asks you for this code in a message or a call. If you "
        + "didn’t ask for it, you can ignore this email.";

    static EmailText verification(String code) {
        String use = "Type this code in Revue to confirm this address as your recovery email. It works for 24 hours, "
            + "or until you ask for a new one.";
        return new EmailText(
            "Confirm your recovery email for Revue",
            page(paragraph(use) + codeLine(code) + paragraph(CODE_SAFETY)),
            String.join("\n\n", use, code, CODE_SAFETY));
    }

    static EmailText passwordReset(Username username, String code) {
        String use = "Type this code in Revue to set a new password. It works for 30 minutes, or until you ask for a "
            + "new one.";
        String owner = "Your username is ";
        return new EmailText(
            "Set a new password for Revue",
            page(
                paragraph(use) + codeLine(code) + paragraph(owner + "<strong>" + username.value() + "</strong>.")
                    + paragraph(CODE_SAFETY)),
            String.join("\n\n", use, code, owner + username.value() + ".", CODE_SAFETY));
    }

    static EmailText notice(Notice notice) {
        return switch (notice) {
            case PASSWORD_CHANGED -> notice(
                "Your Revue password was changed",
                "The password of your Revue account was changed, and every other device was signed out.");
            case EMAIL_REPLACED -> notice(
                "Your Revue recovery email was changed",
                "Your Revue account now has a different recovery email. Revue won’t send codes to this address "
                    + "anymore.");
            case EMAIL_REMOVED -> notice(
                "Your Revue recovery email was removed",
                "This address was removed from your Revue account. Revue won’t send codes to it anymore.");
        };
    }

    private static EmailText notice(String subject, String change) {
        String help = "If this was you, there’s nothing else to do. If it wasn’t, reply to this email right away.";
        return new EmailText(subject, page(paragraph(change) + paragraph(help)), change + "\n\n" + help);
    }

    /** A deck's name and its sender come from students, so every word is escaped. */
    static EmailText parts(String subject, List<Part> parts, String closing, String siteUrl) {
        String html = parts.stream().map(part -> part(part, siteUrl)).collect(Collectors.joining());
        String plain = parts.stream()
            .map(part -> String.join("\n", part.title(), part.text(), siteUrl + part.path()))
            .collect(Collectors.joining("\n\n"));
        return new EmailText(subject, page(html + paragraph(HtmlUtils.htmlEscape(closing))), plain + "\n\n" + closing);
    }

    private static String part(Part part, String siteUrl) {
        return "<div style=\"margin:0 0 16px;padding:16px;border:1px solid #dfe0ea;border-radius:16px\">"
            + paragraph(
                "<strong>" + HtmlUtils.htmlEscape(part.title()) + "</strong><br>" + HtmlUtils.htmlEscape(part.text()))
            + "<a href=\"" + HtmlUtils.htmlEscape(siteUrl + part.path())
            + "\" style=\"display:block;padding:12px;border-radius:24px;background:#3730a3;color:#ffffff;"
            + "text-align:center;font-weight:700;text-decoration:none\">" + HtmlUtils.htmlEscape(part.buttonText())
            + "</a></div>";
    }

    // Styling makes the gap, so a long press still selects all eight digits. Philippine landline numbers also have
    // eight digits, so the page asks mail apps not to turn the code into a phone link.
    private static String codeLine(String code) {
        return "<p style=\"margin:24px 0;font-size:32px;line-height:40px;font-weight:700\">"
            + "<span style=\"margin-right:12px\">" + code.substring(0, DIGITS_BEFORE_THE_GAP) + "</span><span>"
            + code.substring(DIGITS_BEFORE_THE_GAP) + "</span></p>";
    }

    private static String paragraph(String text) {
        return "<p style=\"margin:0 0 16px\">" + text + "</p>";
    }

    private static String page(String body) {
        return "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">"
            + "<meta name=\"format-detection\" content=\"telephone=no\"></head>"
            + "<body style=\"margin:0;padding:24px;font-family:Arial,sans-serif;font-size:16px;line-height:24px\">"
            + body + "</body></html>";
    }

    @Override
    public String toString() {
        return "EmailText[redacted]";
    }
}
