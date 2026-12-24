package com.revue.identity.application;

/** Whether Revue takes new accounts now: yes, no because the maintainer paused signup, or no because it is full. */
public enum SignupState {
    OPEN,
    PAUSED,
    FULL;

    void requireOpen() {
        if (this == OPEN) {
            return;
        }
        throw new AccountProblem(
            this == FULL ? AccountProblem.Kind.SIGNUP_FULL : AccountProblem.Kind.SIGNUP_PAUSED,
            "New accounts are paused for now, so yours wasn’t created. Check back another day.");
    }
}
