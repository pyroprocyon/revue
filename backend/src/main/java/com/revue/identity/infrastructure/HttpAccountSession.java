package com.revue.identity.infrastructure;

import com.revue.identity.application.AccountSession;
import com.revue.identity.application.DeletionRecovery;
import com.revue.identity.application.SignupInvites;
import com.revue.identity.application.SignupProof;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.io.Serializable;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.AbstractMap.SimpleImmutableEntry;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.AuthenticatedPrincipal;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.session.SessionAuthenticationStrategy;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/** Adapts account sessions to Spring Security, JDBC sessions and CSRF cookies. */
@Component
public class HttpAccountSession implements AccountSession {
    private static final Logger LOG = LoggerFactory.getLogger(HttpAccountSession.class);
    private static final String SIGNUP_GRANT = HttpAccountSession.class.getName() + ".signupGrant";
    private static final String SIGNUP_PROOF = HttpAccountSession.class.getName() + ".signupProof";
    private static final String DELETION_RECOVERY = HttpAccountSession.class.getName() + ".deletionRecovery";
    private static final String ACCOUNT_ID = "accountId";
    private static final String REQUEST_ID = "requestId";
    private static final String CREDENTIAL_VERSION = "credentialVersion";
    private static final String EXPIRES_AT = "expiresAt";

    private final SecurityContextRepository repository;
    private final SessionAuthenticationStrategy strategy;
    private final CookieCsrfTokenRepository csrf;
    private final StoredSessionLimit sessionLimit;
    private final ExpiredSessionCleanup expiredSessions;
    private final Clock clock;
    private final int sessionTimeoutSeconds;

    public HttpAccountSession(
        SecurityContextRepository repository,
        SessionAuthenticationStrategy strategy,
        CookieCsrfTokenRepository csrf,
        StoredSessionLimit sessionLimit,
        ExpiredSessionCleanup expiredSessions,
        Clock clock,
        @Value("${spring.session.timeout}") Duration sessionTimeout) {
        this.repository = repository;
        this.strategy = strategy;
        this.csrf = csrf;
        this.sessionLimit = sessionLimit;
        this.expiredSessions = expiredSessions;
        this.clock = clock;
        sessionTimeoutSeconds = Math.toIntExact(sessionTimeout.toSeconds());
    }

    @Override
    public void establish(Identity identity) {
        var attributes = attributes();
        var authentication = UsernamePasswordAuthenticationToken.authenticated(
            new Principal(identity.accountId(), identity.credentialVersion()),
            null,
            List.of(new SimpleGrantedAuthority("LEARNER")));
        strategy.onAuthentication(authentication, attributes.getRequest(), response(attributes));
        var context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(authentication);
        SecurityContextHolder.setContext(context);
        repository.saveContext(context, attributes.getRequest(), response(attributes));
        var session = attributes.getRequest().getSession(false);
        if (session != null) {
            session.setMaxInactiveInterval(sessionTimeoutSeconds);
            session.removeAttribute(SIGNUP_GRANT);
            session.removeAttribute(SIGNUP_PROOF);
            session.removeAttribute(DELETION_RECOVERY);
            sessionLimit.endLeastRecentlyUsed(identity.accountId(), session.getId());
        }
    }

    @Override
    public void restart(Identity identity) {
        endSession();
        establish(identity);
    }

    @Override
    public Optional<Identity> current() {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.getPrincipal() instanceof Principal(var accountId, var version)) {
            return Optional.of(new Identity(accountId, version));
        }
        var session = attributes().getRequest().getSession(false);
        if (session != null
            && (hasExpired(signupGrant(session).map(SignupInvites.Grant::expiresAt))
                || hasExpired(deletionRecovery(session).map(DeletionRecovery::expiresAt)))) {
            session.invalidate();
        }
        return Optional.empty();
    }

    private boolean hasExpired(Optional<Instant> expiresAt) {
        return expiresAt.filter(expiry -> !clock.instant().isBefore(expiry)).isPresent();
    }

    @Override
    public Optional<SignupInvites.Grant> signupGrant() {
        return signupGrant(attributes().getRequest().getSession(false));
    }

    private static Optional<SignupInvites.Grant> signupGrant(@Nullable HttpSession session) {
        if (session != null
            && session.getAttribute(SIGNUP_GRANT) instanceof Map.Entry<?, ?> entry
            && entry.getKey() instanceof Instant expiresAt
            && entry.getValue() instanceof String revision) {
            return Optional.of(new SignupInvites.Grant(expiresAt, revision));
        }
        return Optional.empty();
    }

    @Override
    public void storeSignupGrant(SignupInvites.Grant grant) {
        var request = attributes().getRequest();
        var session = request.getSession(false);
        if (session == null || holdsDeletionRecovery(session)) {
            session = request.getSession();
            session.removeAttribute(DELETION_RECOVERY);
            session.setMaxInactiveInterval(secondsUntil(grant.expiresAt()));
        }
        session.setAttribute(SIGNUP_GRANT, new SimpleImmutableEntry<>(grant.expiresAt(), grant.revision()));
    }

    @Override
    public void storeSignupProof(SignupProof proof) {
        attributes().getRequest()
            .getSession()
            .setAttribute(
                SIGNUP_PROOF,
                Map.of(
                    ACCOUNT_ID,
                    proof.identity().accountId(),
                    CREDENTIAL_VERSION,
                    proof.identity().credentialVersion(),
                    EXPIRES_AT,
                    proof.expiresAt()));
    }

    @Override
    public Optional<SignupProof> signupProof() {
        var session = attributes().getRequest().getSession(false);
        if (session != null
            && session.getAttribute(SIGNUP_PROOF) instanceof Map<?, ?> stored
            && stored.get(ACCOUNT_ID) instanceof UUID accountId
            && stored.get(CREDENTIAL_VERSION) instanceof Long version
            && stored.get(EXPIRES_AT) instanceof Instant expiresAt) {
            return Optional.of(new SignupProof(new Identity(accountId, version), expiresAt));
        }
        return Optional.empty();
    }

    private int secondsUntil(Instant expiry) {
        long secondsRemaining = Duration.between(clock.instant(), expiry).toSeconds();
        return Math.toIntExact(Math.max(1, secondsRemaining + 1));
    }

    @Override
    public void openDeletionRecovery(DeletionRecovery recovery) {
        endSession();
        var request = attributes().getRequest();
        var session = request.getSession();
        session.setMaxInactiveInterval(secondsUntil(recovery.expiresAt()));
        session.setAttribute(
            DELETION_RECOVERY,
            Map.of(
                ACCOUNT_ID,
                recovery.accountId(),
                REQUEST_ID,
                recovery.requestId(),
                CREDENTIAL_VERSION,
                recovery.credentialVersion(),
                EXPIRES_AT,
                recovery.expiresAt()));
        request.setAttribute(AccountOperationLogFilter.DELETION_RECOVERY_ACCOUNT, recovery.accountId().toString());
        expiredSessions.deleteAfterDeletionSignIn();
    }

    @Override
    public Optional<DeletionRecovery> deletionRecovery() {
        return deletionRecovery(attributes().getRequest().getSession(false))
            .filter(recovery -> clock.instant().isBefore(recovery.expiresAt()));
    }

    private static Optional<DeletionRecovery> deletionRecovery(@Nullable HttpSession session) {
        if (session != null
            && session.getAttribute(DELETION_RECOVERY) instanceof Map<?, ?> stored
            && stored.get(ACCOUNT_ID) instanceof UUID accountId
            && stored.get(REQUEST_ID) instanceof UUID requestId
            && stored.get(CREDENTIAL_VERSION) instanceof Long version
            && stored.get(EXPIRES_AT) instanceof Instant expiresAt) {
            return Optional.of(new DeletionRecovery(accountId, requestId, version, expiresAt));
        }
        return Optional.empty();
    }

    static boolean holdsDeletionRecovery(HttpSession session) {
        return session.getAttribute(DELETION_RECOVERY) != null;
    }

    @Override
    public void endDeletionRecovery() {
        endSession();
    }

    @Override
    public void clear() {
        if (endSession()) {
            LOG.atInfo()
                .addKeyValue("event.name", "auth.session_invalidated")
                .addKeyValue("event.outcome", "success")
                .addKeyValue("event.reason", "account_no_longer_eligible")
                .addKeyValue("entity.type", "session")
                .addKeyValue("state.from", "authenticated")
                .addKeyValue("state.to", "invalidated")
                .log("Stale account session invalidated");
        }
    }

    private boolean endSession() {
        SecurityContextHolder.clearContext();
        var attributes = attributes();
        HttpServletRequest request = attributes.getRequest();
        csrf.saveToken(null, request, response(attributes));
        var session = request.getSession(false);
        if (session == null) {
            return false;
        }
        session.invalidate();
        return true;
    }

    @Override
    public Csrf csrf() {
        var attributes = attributes();
        var token = csrf.loadDeferredToken(attributes.getRequest(), response(attributes)).get();
        return new Csrf(token.getToken(), token.getHeaderName());
    }

    private static ServletRequestAttributes attributes() {
        return (ServletRequestAttributes) RequestContextHolder.currentRequestAttributes();
    }

    private static HttpServletResponse response(ServletRequestAttributes attributes) {
        return Objects.requireNonNull(attributes.getResponse());
    }

    /**
     * Spring Session stores the name with each session. The account ID alone also finds the sessions from before a
     * password change.
     */
    private record Principal(UUID accountId, long version) implements AuthenticatedPrincipal, Serializable {
        @Override
        public String getName() {
            return accountId.toString();
        }
    }
}
