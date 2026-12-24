package com.revue.identity.application;

/** Reads the maintainer's account cap and pause, and compares the cap with the number of accounts. */
public interface SignupLimitStore {
    SignupState state();

    /** Makes other signups wait until the caller's transaction ends, so two can't both take the last place. */
    SignupState lockedState();
}
