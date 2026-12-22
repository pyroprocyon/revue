package com.revue.identity.application;

import com.revue.identity.domain.PasswordHash;
import com.revue.identity.domain.PasswordPolicy;
import com.revue.identity.domain.Username;
import org.springframework.stereotype.Service;

/** Lets a signed-in learner replace their password. */
@Service
public class PasswordChange {
    private final PasswordProof proof;
    private final PasswordHasher hasher;
    private final PasswordResetStore store;
    private final AccountSession session;
    private final AccountEmails emails;

    public PasswordChange(
        PasswordProof proof,
        PasswordHasher hasher,
        PasswordResetStore store,
        AccountSession session,
        AccountEmails emails) {
        this.proof = proof;
        this.hasher = hasher;
        this.store = store;
        this.session = session;
        this.emails = emails;
    }

    /**
     * Keeps this browser signed in, ends every other session and tells the recovery email. The change is refused
     * unless the account is still at this session's credential version, so it can't undo a reset, a deletion request or
     * another change.
     */
    public void change(AccountService.EligibleAccount account, String currentPassword, String newPassword) {
        var username = new Username(account.profile().username());
        requireAccepted(username, newPassword);
        PasswordHash replacement = proof.prove(username, currentPassword, _ -> {
            requireDifferent(currentPassword, newPassword);
            return hasher.encode(newPassword);
        });
        var identity = account.identity();
        var replaced = store
            .replace(
                identity.accountId(),
                identity.credentialVersion(),
                replacement,
                PasswordResetStore.ReplacedBy.LEARNER)
            .orElseThrow(LoginCommit::rejected);
        if (replaced.recoveryEmail() != null) {
            emails.tell(identity.accountId(), replaced.recoveryEmail(), AccountEmails.Notice.PASSWORD_CHANGED);
        }
        session.restart(new AccountSession.Identity(identity.accountId(), identity.credentialVersion() + 1));
    }

    private static void requireAccepted(Username username, String newPassword) {
        try {
            PasswordPolicy.validateNew(username, newPassword);
        } catch (IllegalArgumentException refusal) {
            throw notAccepted(refusal.getMessage());
        }
    }

    private static void requireDifferent(String provedPassword, String newPassword) {
        if (newPassword.equals(provedPassword)) {
            throw notAccepted("That’s your current password. Choose a different one.");
        }
    }

    private static AccountProblem notAccepted(String reason) {
        return new AccountProblem(AccountProblem.Kind.PASSWORD_NOT_ACCEPTED, reason);
    }
}
