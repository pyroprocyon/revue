package com.revue.identity.application;

import com.revue.identity.domain.PasswordPolicy;
import com.revue.identity.domain.Username;

final class NewPasswordRules {
    private NewPasswordRules() {
    }

    static void requireAccepted(Username username, String newPassword) {
        refuseWithItsReason(() -> PasswordPolicy.validateNew(username, newPassword));
    }

    /** Checks everything but the username, before the learner has proved which account is theirs. */
    static void requireAccepted(String newPassword) {
        refuseWithItsReason(() -> PasswordPolicy.validateNew(newPassword));
    }

    static AccountProblem sameAsCurrent() {
        return notAccepted("That’s your current password. Choose a different one.");
    }

    private static void refuseWithItsReason(Runnable policy) {
        try {
            policy.run();
        } catch (IllegalArgumentException refusal) {
            throw notAccepted(refusal.getMessage());
        }
    }

    private static AccountProblem notAccepted(String reason) {
        return new AccountProblem(AccountProblem.Kind.PASSWORD_NOT_ACCEPTED, reason);
    }
}
