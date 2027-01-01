package com.revue.reviews.application;

import java.util.List;

/** Sends an email to the maintainer and waits for the answer. */
public interface MaintainerMail {
    /** One part of the email, with a button to a page of Revue. */
    record Item(String title, String text, String buttonText, String path) {
    }

    boolean available();

    /** Returns false only when the email surely didn't go out. */
    boolean send(String subject, List<Item> items, String closing);
}
