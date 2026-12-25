package com.revue.identity.application;

import com.revue.identity.domain.EmailAddress;
import com.revue.identity.domain.Username;
import org.jspecify.annotations.Nullable;

/** The wrong sign-ins counted against a name on the learner's network. */
public interface WrongSignIns {
    /** Lets a learner who proved the account is theirs sign in at once with any of its names. */
    void forget(Username username, @Nullable EmailAddress email);
}
