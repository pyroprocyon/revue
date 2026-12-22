package com.revue.identity.infrastructure.email;

import java.net.URI;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** How Revue reaches the email service. A blank key turns email off. */
@ConfigurationProperties("revue.email")
record EmailSettings(String apiKey, URI apiUrl, String from, String replyTo) {
    EmailSettings {
        apiKey = apiKey.strip();
    }

    @Override
    public String toString() {
        return "EmailSettings[redacted]";
    }
}
