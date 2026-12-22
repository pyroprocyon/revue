package com.revue.identity.infrastructure;

import com.revue.identity.application.AccountProblem;
import com.revue.identity.application.AccountService;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.event.Level;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.stereotype.Component;

/**
 * Under a local copy of the hosted service's 0.15 CPU limit, the first sign-in after a start took about 0.9 seconds,
 * because most of its code had never run, and 0.45 seconds with this. It refuses one sign-in before the server accepts
 * requests. A database failure here only leaves that first sign-in slower, so it doesn't stop the server. The image's
 * training run has no database, so it turns this off.
 */
@Component
@ConditionalOnBooleanProperty(name = "revue.sign-in.warm-up", matchIfMissing = true)
class SignInWarmUp implements SmartInitializingSingleton {
    private static final Logger LOG = LoggerFactory.getLogger(SignInWarmUp.class);

    private final AccountService accounts;

    SignInWarmUp(AccountService accounts) {
        this.accounts = accounts;
    }

    @Override
    public void afterSingletonsInstantiated() {
        long started = System.nanoTime();
        try {
            accounts.signIn("startup-warm-up", UUID.randomUUID().toString());
        } catch (RuntimeException refusal) {
            boolean checkedThePassword = refusal instanceof AccountProblem problem
                && problem.kind() == AccountProblem.Kind.INVALID_CREDENTIALS;
            var event = LOG.atLevel(checkedThePassword ? Level.INFO : Level.WARN)
                .addKeyValue("event.name", "auth.sign_in_warm_up")
                .addKeyValue("event.outcome", checkedThePassword ? "success" : "failure")
                .addKeyValue("event.duration", System.nanoTime() - started);
            if (!checkedThePassword) {
                event.addKeyValue("error.type", refusal.getClass().getName());
            }
            event.log("Sign-in warm-up finished");
        }
    }
}
