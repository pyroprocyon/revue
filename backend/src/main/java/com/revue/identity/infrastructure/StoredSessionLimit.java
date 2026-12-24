package com.revue.identity.infrastructure;

import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Keeps an account's most recently used sessions. A correct sign-in is never refused and each session lasts 30 days,
 * so one script could otherwise fill the free Neon database.
 */
@Component
class StoredSessionLimit {
    static final int SESSIONS_PER_ACCOUNT = 20;

    private static final Logger LOG = LoggerFactory.getLogger(StoredSessionLimit.class);

    private final JdbcClient jdbc;

    StoredSessionLimit(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** The learner is already signed in when this runs, so a failure is logged and the next sign-in tries again. */
    void endLeastRecentlyUsed(UUID accountId, String newSessionId) {
        try {
            int ended = jdbc.sql("""
                delete from spring_session where primary_id in (
                    select primary_id from spring_session
                    where principal_name = :accountId and session_id <> :newSession
                    order by last_access_time desc, creation_time desc
                    offset :otherSessionsKept)
                """)
                .param("accountId", accountId.toString())
                .param("newSession", newSessionId)
                .param("otherSessionsKept", SESSIONS_PER_ACCOUNT - 1)
                .update();
            if (ended > 0) {
                LOG.atInfo()
                    .addKeyValue("event.name", "auth.session_limit")
                    .addKeyValue("event.outcome", "success")
                    .addKeyValue("entity.type", "account")
                    .addKeyValue("entity.id", accountId.toString())
                    .addKeyValue("session.ended", ended)
                    .log("Least recently used sessions ended");
            }
        } catch (DataAccessException failure) {
            LOG.atWarn()
                .addKeyValue("event.name", "auth.session_limit")
                .addKeyValue("event.outcome", "failure")
                .addKeyValue("event.reason", failure.getClass().getSimpleName())
                .addKeyValue("error.cause_type", failure.getMostSpecificCause().getClass().getSimpleName())
                .addKeyValue("entity.type", "account")
                .addKeyValue("entity.id", accountId.toString())
                .log("Ending old sessions failed; the account's next sign-in will retry");
        }
    }
}
