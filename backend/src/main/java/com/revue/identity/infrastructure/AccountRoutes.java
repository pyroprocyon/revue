package com.revue.identity.infrastructure;

import static org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher.pathPattern;

import org.springframework.http.HttpMethod;
import org.springframework.security.web.util.matcher.RequestMatcher;

/** Shares route matching between the security chain and account filters. */
final class AccountRoutes {
    static final RequestMatcher INVITE = pathPattern(HttpMethod.POST, "/api/v1/auth/invite");
    static final RequestMatcher SIGNUP_GRANT = pathPattern(HttpMethod.GET, "/api/v1/auth/invite");
    static final RequestMatcher SIGNUP_STATUS = pathPattern(HttpMethod.GET, "/api/v1/auth/signup");
    static final RequestMatcher REGISTER = pathPattern(HttpMethod.POST, "/api/v1/auth/register");
    static final RequestMatcher LOGIN = pathPattern(HttpMethod.POST, "/api/v1/auth/login");
    static final RequestMatcher LOGOUT = pathPattern(HttpMethod.POST, "/api/v1/auth/logout");
    static final RequestMatcher PASSWORD_RESET_REQUEST = pathPattern(HttpMethod.POST, "/api/v1/auth/password-reset");
    static final RequestMatcher PASSWORD_RESET_CONFIRM = pathPattern(
        HttpMethod.POST,
        "/api/v1/auth/password-reset/confirm");
    static final RequestMatcher PASSWORD_CHANGE = pathPattern(HttpMethod.POST, "/api/v1/me/password");
    static final RequestMatcher EMAIL = pathPattern("/api/v1/me/email/**");
    static final RequestMatcher EMAIL_STATE = pathPattern(HttpMethod.GET, "/api/v1/me/email");
    static final RequestMatcher EMAIL_PROPOSAL = pathPattern(HttpMethod.POST, "/api/v1/me/email");
    static final RequestMatcher EMAIL_RESEND = pathPattern(HttpMethod.POST, "/api/v1/me/email/resend");
    static final RequestMatcher EMAIL_CONFIRM = pathPattern(HttpMethod.POST, "/api/v1/me/email/confirm");
    static final RequestMatcher EMAIL_CANCEL = pathPattern(HttpMethod.POST, "/api/v1/me/email/cancel");
    static final RequestMatcher EMAIL_REMOVAL = pathPattern(HttpMethod.POST, "/api/v1/me/email/removal");
    static final RequestMatcher DELETION_REQUEST = pathPattern(HttpMethod.POST, "/api/v1/me/deletion");
    static final RequestMatcher DELETION_STATUS = pathPattern(HttpMethod.GET, "/api/v1/auth/deletion");
    static final RequestMatcher DELETION_CANCEL = pathPattern(HttpMethod.POST, "/api/v1/auth/deletion/cancel");
    static final RequestMatcher DECK_REPORT = pathPattern(HttpMethod.POST, "/api/v1/shared-decks/*/reports");
    static final RequestMatcher AUTH = pathPattern("/api/v1/auth/**");
    static final RequestMatcher PROFILE = pathPattern("/api/v1/me");
    static final RequestMatcher API = pathPattern("/api/**");
    static final RequestMatcher OPERATIONS = pathPattern("/actuator/**");

    private AccountRoutes() {
    }
}
