package com.revue.identity.application;

import java.util.List;

/** Sends an email to the address that also receives support questions. */
public interface MaintainerEmails {
    /** One part of an email, with a button to a page of Revue. */
    record Part(String title, String text, String buttonText, String path) {
    }

    boolean canSend();

    /** Waits for the email service. Returns false only when the email surely didn't go out. */
    boolean sendToMaintainer(String subject, List<Part> parts, String closing);
}
