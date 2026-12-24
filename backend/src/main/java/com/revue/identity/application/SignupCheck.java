package com.revue.identity.application;

import java.util.Optional;
import org.jspecify.annotations.Nullable;

/** Asks an outside service whether a script is filling in Create account. */
public interface SignupCheck {
    /** The public key the page needs to run the check, or empty when the check is off. */
    Optional<String> pageKey();

    /**
     * Returns when the check is off or the service accepts the page's token. Otherwise it throws an
     * {@link AccountProblem}. The call can take seconds, so make it outside any transaction or admission permit.
     */
    void confirm(@Nullable String token);
}
