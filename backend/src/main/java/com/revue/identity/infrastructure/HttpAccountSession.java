package com.revue.identity.infrastructure;

import com.revue.identity.application.AccountSession;
import com.revue.identity.application.SignupInvites;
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

    private final SecurityContextRepository repository;
    private final SessionAuthenticationStrategy strategy;
    private final CookieCsrfTokenRepository csrf;
    private final Clock clock;
    private final int sessionTimeoutSeconds;

    public HttpAccountSession(
        SecurityContextRepository repository,
        SessionAuthenticationStrategy strategy,
        CookieCsrfTokenRepository csrf,
        Clock clock,
        @Value("${spring.session.timeout}") Duration sessionTimeout) {
        this.repository = repository;
        this.strategy = strategy;
        this.csrf = csrf;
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
        if (session != null && session.getAttribute(SIGNUP_GRANT) != null) {
            session.setMaxInactiveInterval(sessionTimeoutSeconds);
            session.removeAttribute(SIGNUP_GRANT);
        }
    }

    @Override
    public Optional<Identity> current() {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.getPrincipal() instanceof Principal(var accountId, var version)) {
            return Optional.of(new Identity(accountId, version));
        }
        var session = attributes().getRequest().getSession(false);
        if (session != null
            && signupGrant(session).filter(grant -> !clock.instant().isBefore(grant.expiresAt())).isPresent()) {
            session.invalidate();
        }
        return Optional.empty();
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
        if (session == null) {
            session = request.getSession();
            long secondsRemaining = Duration.between(clock.instant(), grant.expiresAt()).toSeconds();
            session.setMaxInactiveInterval(Math.toIntExact(Math.max(1, secondsRemaining + 1)));
        }
        session.setAttribute(SIGNUP_GRANT, new SimpleImmutableEntry<>(grant.expiresAt(), grant.revision()));
    }

    @Override
    public void clear() {
        SecurityContextHolder.clearContext();
        var attributes = attributes();
        HttpServletRequest request = attributes.getRequest();
        var session = request.getSession(false);
        if (session != null) {
            session.invalidate();
            LOG.atInfo()
                .addKeyValue("event.name", "auth.session_invalidated")
                .addKeyValue("event.outcome", "success")
                .addKeyValue("event.reason", "account_no_longer_eligible")
                .addKeyValue("entity.type", "session")
                .addKeyValue("state.from", "authenticated")
                .addKeyValue("state.to", "invalidated")
                .log("Stale account session invalidated");
        }
        csrf.saveToken(null, request, response(attributes));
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

    private record Principal(UUID accountId, long version) implements Serializable {
    }
}
