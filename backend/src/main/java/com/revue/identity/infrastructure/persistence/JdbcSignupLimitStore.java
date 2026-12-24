package com.revue.identity.infrastructure.persistence;

import com.revue.identity.application.SignupLimitStore;
import com.revue.identity.application.SignupState;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Repository
class JdbcSignupLimitStore implements SignupLimitStore {
    private static final Logger LOG = LoggerFactory.getLogger(JdbcSignupLimitStore.class);

    private final JdbcClient jdbc;

    JdbcSignupLimitStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public SignupState state() {
        return stateUnder(jdbc.sql("select account_cap, paused from signup_settings").query(Settings.class).optional());
    }

    // The accounts are counted in a second statement. In one statement, PostgreSQL would count them as they were before
    // the wait for the lock, and so miss the account that the signup ahead just made.
    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public SignupState lockedState() {
        return stateUnder(
            jdbc.sql("select account_cap, paused from signup_settings for update").query(Settings.class).optional());
    }

    private SignupState stateUnder(Optional<Settings> settings) {
        if (settings.isEmpty()) {
            LOG.atError()
                .addKeyValue("event.name", "signup.settings_missing")
                .addKeyValue("event.outcome", "failure")
                .log("Signup is paused because signup_settings has no row");
            return SignupState.PAUSED;
        }
        if (settings.get().paused()) {
            return SignupState.PAUSED;
        }
        return accounts() < settings.get().accountCap() ? SignupState.OPEN : SignupState.FULL;
    }

    /** An account waiting for deletion holds its place, because its learner can still cancel the deletion. */
    private long accounts() {
        return jdbc.sql("select count(*) from users").query(Long.class).single();
    }

    private record Settings(int accountCap, boolean paused) {
    }
}
