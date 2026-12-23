package com.revue.identity.domain;

import java.util.Optional;
import org.jspecify.annotations.Nullable;

/** What a learner typed to name their account. Text that can be neither kind of name matches nobody. */
public record AccountName(@Nullable Username username, @Nullable EmailAddress email) {
    /** Reads the typed text. The @ tells the two kinds apart, because a username can't hold one. */
    public static AccountName typed(String text) {
        try {
            return text.contains("@") ? new AccountName(null, new EmailAddress(text)) : of(new Username(text));
        } catch (IllegalArgumentException _) {
            return new AccountName(null, null);
        }
    }

    public static AccountName of(Username username) {
        return new AccountName(username, null);
    }

    /** One form for every way to type the same name, or empty for text that matches nobody. */
    public Optional<String> value() {
        if (email != null) {
            return Optional.of(email.value());
        }
        return Optional.ofNullable(username).map(Username::value);
    }
}
