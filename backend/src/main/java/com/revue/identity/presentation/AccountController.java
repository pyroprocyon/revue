package com.revue.identity.presentation;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.revue.identity.application.AccountService;
import com.revue.identity.application.SignupConsent;
import com.revue.identity.application.SignupSource;
import com.revue.identity.application.SignupStatus;
import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Exposes the pilot account and CSRF endpoints through the application service. */
@RestController
public class AccountController {
    private final AccountService accounts;
    private final SignupStatus signupStatus;

    public AccountController(AccountService accounts, SignupStatus signupStatus) {
        this.accounts = accounts;
        this.signupStatus = signupStatus;
    }

    /** Returns a CSRF token for the browser's next request and the learner it was issued for. */
    @GetMapping("/api/v1/auth/csrf")
    public FormTokenResponse csrf(@RequestParam(required = false) String scope) {
        var form = accounts.csrf(!"invite".equals(scope));
        return new FormTokenResponse(form.token(), form.headerName(), form.username(), form.signupCheckKey());
    }

    /** The form token as the page reads it. While the signup check is off, the answer leaves its key out. */
    public record FormTokenResponse(
        String token,
        String headerName,
        @Nullable String username,
        @JsonInclude(JsonInclude.Include.NON_NULL) @Nullable String signupCheckKey) {
        @Override
        public String toString() {
            return "FormTokenResponse[redacted]";
        }
    }

    /** Accepts the pilot code from the form body and grants this browser access to signup. */
    @PostMapping(path = "/api/v1/auth/invite", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void verifySignupInvite(@RequestParam(defaultValue = "") String code, HttpServletRequest request) {
        if (request.getQueryString() != null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        accounts.verifySignupInvite(code);
    }

    /** Checks the grant when the browser opens or refreshes the registration form. */
    @GetMapping("/api/v1/auth/invite")
    public ResponseEntity<Void> signupGrant() {
        return accounts.hasSignupGrant()
            ? ResponseEntity.noContent().build()
            : ResponseEntity.status(HttpStatus.FORBIDDEN).build();
    }

    /** Tells the signup page whether to show the form. */
    @GetMapping("/api/v1/auth/signup")
    public SignupAnswer signup() {
        return new SignupAnswer(signupStatus.paused());
    }

    /** Paused also means full, because the page tells a visitor the same in both cases. */
    public record SignupAnswer(boolean paused) {
    }

    /**
     * Creates a username account. The page sends a token only while the signup check is on. A page opened before the
     * consent line existed sends no versions. One opened before signups were counted sends no source.
     */
    @PostMapping(path = "/api/v1/auth/register", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    public AccountService.Profile register(
        @RequestParam String username,
        @RequestParam String password,
        @RequestParam(required = false) @Nullable String signupConsentVersion,
        @RequestParam(required = false) @Nullable String privacyNoticeVersion,
        @RequestParam(required = false) @Nullable String signupCheckToken,
        @RequestParam(required = false) @Nullable String from,
        @RequestParam(required = false) @Nullable String reviewer) {
        SignupConsent consent = SignupConsent.shown(signupConsentVersion, privacyNoticeVersion).orElse(null);
        return accounts.register(username, password, consent, signupCheckToken, new SignupSource(from, reviewer));
    }

    /** Authenticates a learner and establishes the browser session. The username field also takes a verified email. */
    @PostMapping(path = "/api/v1/auth/login", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    public AccountService.Profile signIn(@RequestParam String username, @RequestParam String password) {
        return accounts.signIn(username, password);
    }

    /** Reports session status for public navigation without exposing profile details. */
    @GetMapping("/api/v1/auth/session")
    public SessionStatus session() {
        return new SessionStatus(accounts.signedIn());
    }

    /** Public navigation needs only the presence of an eligible session. */
    public record SessionStatus(boolean signedIn) {
    }

    /** Returns the current eligible account's public profile. */
    @GetMapping("/api/v1/me")
    public AccountService.Profile current(
        @RequestAttribute(AccountService.EligibleAccount.REQUEST_ATTRIBUTE) AccountService.EligibleAccount account) {
        return account.profile();
    }
}
