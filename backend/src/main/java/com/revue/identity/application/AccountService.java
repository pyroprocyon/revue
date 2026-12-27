package com.revue.identity.application;

import com.revue.identity.domain.Account;
import com.revue.identity.domain.AccountName;
import com.revue.identity.domain.PasswordHash;
import com.revue.identity.domain.PasswordPolicy;
import com.revue.identity.domain.Username;
import java.time.Clock;
import java.util.Optional;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;

/** Coordinates registration, password verification and learner sessions. */
@Service
public class AccountService {
    private final AccountQueries accounts;
    private final RegistrationCommit registration;
    private final LoginCommit login;
    private final PasswordHasher hasher;
    private final AuthenticationAdmission admission;
    private final AccountSession session;
    private final SignupInvites invites;
    private final SignupStatus signupStatus;
    private final SignupCheck signupCheck;
    private final SignupCount signupCount;
    private final Clock clock;

    public AccountService(
        AccountQueries accounts,
        RegistrationCommit registration,
        LoginCommit login,
        PasswordHasher hasher,
        AuthenticationAdmission admission,
        AccountSession session,
        SignupInvites invites,
        SignupStatus signupStatus,
        SignupCheck signupCheck,
        SignupCount signupCount,
        Clock clock) {
        this.accounts = accounts;
        this.registration = registration;
        this.login = login;
        this.hasher = hasher;
        this.admission = admission;
        this.session = session;
        this.invites = invites;
        this.signupStatus = signupStatus;
        this.signupCheck = signupCheck;
        this.signupCount = signupCount;
        this.clock = clock;
    }

    public void verifySignupInvite(String code) {
        session.storeSignupGrant(invites.verify(code));
    }

    public boolean hasSignupGrant() {
        return invites.configured() && session.signupGrant().filter(invites::accepts).isPresent();
    }

    /**
     * Checks that signup is open, validates the entries, confirms the page's token when the signup check is on, hashes
     * the password and creates an account. For the next minutes, this browser can add the account's first recovery
     * email without the password.
     */
    public Profile register(
        String rawUsername,
        String password,
        @Nullable SignupConsent consent,
        @Nullable String signupCheckToken,
        SignupSource source) {
        if (!hasSignupGrant()) {
            throw new AccountProblem(
                AccountProblem.Kind.INVITE_REQUIRED,
                "Verify an invite code to create an account.");
        }
        signupStatus.requireOpen();
        Username username = new Username(rawUsername);
        PasswordPolicy.validateNew(username, password);
        signupCheck.confirm(signupCheckToken);
        PasswordHash hash;
        try (var _ = admission.enter(username.value())) {
            hash = hasher.encode(password);
        }
        var result = createAccount(new RegistrationCommit.UsernameRegistration(username, hash, consent));
        signupCount.accountCreated(source);
        var identity = new AccountSession.Identity(result.accountId(), result.credentialVersion());
        session.establish(identity);
        session.storeSignupProof(new SignupProof(identity, clock.instant().plus(SignupProof.LIFETIME)));
        return current();
    }

    private RegistrationCommit.Result createAccount(RegistrationCommit.UsernameRegistration prepared) {
        try {
            return registration.registerUsername(prepared);
        } finally {
            signupStatus.forget();
        }
    }

    /**
     * Verifies credentials and establishes a session for the confirmed account version. The name is a username or a
     * verified email. For an account waiting for deletion, the browser instead gets a recovery session, and the call
     * fails with {@link DeletionPending}.
     */
    public Profile signIn(String typedName, String password) {
        AccountName name = AccountName.typed(typedName);
        String typedKey = name.value().orElseThrow(LoginCommit::rejected);
        try {
            PasswordPolicy.validateExisting(password);
        } catch (IllegalArgumentException _) {
            throw LoginCommit.rejected();
        }
        Account account;
        try (var _ = admission.enter(typedKey)) {
            var stored = find(name);
            boolean matches = hasher.matches(password, stored.map(AccountQueries.Credentials::hash).orElse(null));
            if (stored.isEmpty() || !matches) {
                throw LoginCommit.rejected();
            }
            account = stored.get().account();
        }
        switch (login.confirmSignIn(account.id(), account.credentialVersion())) {
            case LoginCommit.SignedIn(var identity) -> session.establish(identity);
            case LoginCommit.WaitingForDeletion(var recovery) -> {
                session.openDeletionRecovery(recovery);
                throw new DeletionPending(account.username());
            }
        }
        return current();
    }

    private Optional<AccountQueries.Credentials> find(AccountName name) {
        return name.email() == null ? accounts.byUsername(name.username()) : accounts.byVerifiedEmail(name.email());
    }

    /** Returns the current eligible account or rejects an invalid session. */
    public Profile current() {
        return eligibleAccount().profile();
    }

    /** Public navigation can check for an eligible session without requesting private access. */
    public boolean signedIn() {
        return currentAccount().isPresent();
    }

    public EligibleAccount eligibleAccount() {
        return currentAccount().orElseThrow(LoginCommit::rejected);
    }

    private Optional<EligibleAccount> currentAccount() {
        var current = session.current();
        if (current.isEmpty()) {
            return Optional.empty();
        }
        var eligible = eligible(current.get());
        if (eligible.isEmpty()) {
            session.clear();
        }
        return eligible;
    }

    private Optional<EligibleAccount> eligible(AccountSession.Identity identity) {
        return accounts.sessionUsername(identity.accountId(), identity.credentialVersion())
            .map(username -> new EligibleAccount(identity, new Profile(username.value())));
    }

    /**
     * Returns the form token with the learner it was issued for. An ineligible session is not cleared here, because
     * clearing also deletes the token cookie that this response hands out.
     */
    public FormToken csrf(boolean includeLearner) {
        var learner = includeLearner
            ? session.current().flatMap(this::eligible).map(account -> account.profile().username())
            : Optional.<String>empty();
        var token = session.csrf();
        return new FormToken(
            token.token(),
            token.headerName(),
            learner.orElse(null),
            signupCheck.pageKey().orElse(null));
    }

    /**
     * Form token, its request header, the eligible learner it was issued for and the signup check's public key, with
     * redacted diagnostic output.
     */
    public record FormToken(
        String token,
        String headerName,
        @Nullable String username,
        @Nullable String signupCheckKey) {
        @Override
        public String toString() {
            return "FormToken[redacted]";
        }
    }

    /** Account facts confirmed for this request, including the credential version checked for private access. */
    public record EligibleAccount(AccountSession.Identity identity, Profile profile) {
        public static final String REQUEST_ATTRIBUTE = "revue.eligibleAccount";
    }

    /** Public account details returned to the signed-in learner. */
    public record Profile(String username) {
    }
}
