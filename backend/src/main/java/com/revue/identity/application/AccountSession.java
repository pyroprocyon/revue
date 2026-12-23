package com.revue.identity.application;

import java.util.Optional;
import java.util.UUID;

/** Establishes and reads the learner session without exposing transport details. */
public interface AccountSession {
    /** Rotates authentication state and records the confirmed account identity. An earlier signup proof ends. */
    void establish(Identity identity);

    /**
     * Ends this browser's session and establishes a new one. Once the credential version changes, a request from
     * another tab deletes the old session, and a reused one would be lost with it.
     */
    void restart(Identity identity);

    Optional<Identity> current();

    Optional<SignupInvites.Grant> signupGrant();

    void storeSignupGrant(SignupInvites.Grant grant);

    /** Keeps the proof in the current session, until the next one is established. */
    void storeSignupProof(SignupProof proof);

    Optional<SignupProof> signupProof();

    /** Replaces whatever session this browser had, so another learner's sign-in can't remain beside the recovery. */
    void openDeletionRecovery(DeletionRecovery recovery);

    /** Returns this browser's recovery proof until it expires. */
    Optional<DeletionRecovery> deletionRecovery();

    void endDeletionRecovery();

    /** Invalidates the current authenticated session. */
    void clear();

    /** Returns the token and header needed for a same-origin state-changing request. */
    Csrf csrf();

    /** Account identity and the credential version proved when the session was established. */
    record Identity(UUID accountId, long credentialVersion) {
    }

    /** CSRF token and request header with redacted diagnostic output. */
    record Csrf(String token, String headerName) {
        @Override
        public String toString() {
            return "Csrf[redacted]";
        }
    }
}
