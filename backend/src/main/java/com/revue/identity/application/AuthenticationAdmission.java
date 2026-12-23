package com.revue.identity.application;

/** Bounds concurrent and per-identity authentication work before password hashing. */
public interface AuthenticationAdmission {
    /** Acquires permission for an authentication attempt or rejects overload. */
    AutoCloseablePermit enter(String key);

    /**
     * Acquires permission without spending one of the shared attempts. A flood of made-up names could otherwise fill
     * the attempts table and stop everyone from signing in, so the caller must limit its tries in its own way.
     */
    AutoCloseablePermit enterWithoutCounting();

    /** Releases an admitted authentication operation when closed. */
    interface AutoCloseablePermit extends AutoCloseable {
        @Override
        void close();
    }
}
