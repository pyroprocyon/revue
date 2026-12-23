package com.revue.identity.application;

import com.revue.identity.domain.Username;

/** Names the account, because the learner may have typed its email. Only a correct password gets this answer. */
public class DeletionPending extends AccountProblem {
    private final String username;

    DeletionPending(Username username) {
        super(Kind.DELETION_PENDING,
            "This account is waiting to be deleted. To cancel, refresh this page and sign in again.");
        this.username = username.value();
    }

    public String username() {
        return username;
    }
}
