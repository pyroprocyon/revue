package com.revue.identity.application;

import com.revue.identity.domain.PasswordPolicy;
import com.revue.identity.domain.Username;
import java.util.function.LongFunction;
import org.springframework.stereotype.Service;

/** Checks a signed-in learner's password again before the account changes. */
@Service
public class PasswordProof {
    private final AccountQueries accounts;
    private final PasswordHasher hasher;
    private final AuthenticationAdmission admission;

    public PasswordProof(AccountQueries accounts, PasswordHasher hasher, AuthenticationAdmission admission) {
        this.accounts = accounts;
        this.hasher = hasher;
        this.admission = admission;
    }

    /**
     * Runs the work with the credential version the password was proved at, under the permit of that check, so hashing
     * a new password there doesn't count as a second try. The check uses the sign-in limit, so a stolen session can't
     * guess the password faster than the sign-in form can.
     */
    public <T> T prove(Username username, String password, LongFunction<T> work) {
        try {
            PasswordPolicy.validateExisting(password);
        } catch (IllegalArgumentException _) {
            throw wrongPassword();
        }
        try (var _ = admission.enter(username.value())) {
            var stored = accounts.byUsername(username).orElseThrow(LoginCommit::rejected);
            if (!hasher.matches(password, stored.hash())) {
                throw wrongPassword();
            }
            return work.apply(stored.account().credentialVersion());
        }
    }

    private static AccountProblem wrongPassword() {
        return new AccountProblem(AccountProblem.Kind.WRONG_PASSWORD, "That password is incorrect.");
    }
}
