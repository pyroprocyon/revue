package com.revue.identity.application;

/** Counts new accounts by where their signup came from, without saying which account. */
public interface SignupCount {
    /** Runs after the account is saved, so it must neither fail nor use the database. */
    void accountCreated(SignupSource source);
}
