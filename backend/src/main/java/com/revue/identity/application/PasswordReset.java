package com.revue.identity.application;

import com.revue.identity.application.ResetCodeStore.CountedTry;
import com.revue.identity.domain.AccountName;
import com.revue.identity.domain.CodeUsage;
import com.revue.identity.domain.PasswordHash;
import java.time.Clock;
import java.time.Duration;
import org.springframework.stereotype.Service;

/**
 * Lets a learner who can't sign in set a new password with a code sent to their recovery email. Neither the answers
 * nor their times may show a stranger whether an account exists.
 */
@Service
public class PasswordReset {
    private static final int REQUESTS_A_MINUTE = 300;
    private static final Duration WAIT_FOR_ROOM_TO_SEND = Duration.ofMinutes(1);
    private static final Duration REFUSED_CODE_ANSWER_TIME = Duration.ofMillis(300);

    private final ResetCodeStore codes;
    private final PasswordResetCommit commit;
    private final PasswordHasher hasher;
    private final CodeHasher codeHasher;
    private final AuthenticationAdmission admission;
    private final AccountEmails emails;
    private final WrongSignIns wrongSignIns;
    private final Clock clock;
    private final MinuteAllowance codeRequests = new MinuteAllowance(REQUESTS_A_MINUTE);
    private final MinuteAllowance confirmations = new MinuteAllowance(REQUESTS_A_MINUTE);

    public PasswordReset(
        ResetCodeStore codes,
        PasswordResetCommit commit,
        PasswordHasher hasher,
        CodeHasher codeHasher,
        AuthenticationAdmission admission,
        AccountEmails emails,
        WrongSignIns wrongSignIns,
        Clock clock) {
        this.codes = codes;
        this.commit = commit;
        this.hasher = hasher;
        this.codeHasher = codeHasher;
        this.admission = admission;
        this.emails = emails;
        this.wrongSignIns = wrongSignIns;
        this.clock = clock;
    }

    /**
     * Sends a code if the name belongs to an account with a verified email that is within its own limits. Only a limit
     * that all names share is refused, and everything else succeeds, so the caller learns nothing about the account.
     */
    public void sendCode(String typedName) {
        emails.requireAvailable();
        var now = clock.instant();
        codeRequests.take(now);
        var found = codes.find(AccountName.typed(typedName), CodeUsage.startOfDay(now), now);
        var refusal = found.usage().refusalAt(now);
        if (refusal.isPresent() && refusal.get().limit() == CodeUsage.Limit.WHOLE_APP) {
            throw RecoveryEmailCommit.limitReached(refusal.get());
        }
        if (!emails.hasRoom()) {
            throw new AccountProblem(
                AccountProblem.Kind.OVERLOADED,
                "Revue is busy. Try again in a minute.",
                WAIT_FOR_ROOM_TO_SEND);
        }
        var recipient = found.recipient();
        if (recipient != null && refusal.isEmpty()) {
            emails.sendResetCode(recipient.accountId(), () -> commit.makeCode(recipient));
        }
    }

    /**
     * Saves the new password and ends every session, but signs nobody in. The reason for refusing a password that
     * equals the username or the current password is given only after the right code, because it describes the account.
     */
    public void confirm(String typedName, String code, String newPassword) {
        emails.requireAvailable();
        confirmations.take(clock.instant());
        NewPasswordRules.requireAccepted(newPassword);
        var proved = prove(AccountName.typed(typedName), code, newPassword);
        var owner = proved.owner();
        var recoveryEmail = commit.savePassword(owner, proved.replacement());
        wrongSignIns.forget(owner.username(), recoveryEmail.orElse(null));
        recoveryEmail
            .ifPresent(address -> emails.tell(owner.accountId(), address, AccountEmails.Notice.PASSWORD_CHANGED));
    }

    /**
     * Takes the hashing permit before it counts the try, so a busy server never costs one. Counting a try takes a
     * database write that an unknown name doesn't need, so every refusal waits for the same moment.
     */
    private Proved prove(AccountName name, String code, String newPassword) {
        long started;
        try (var _ = admission.enterWithoutCounting()) {
            started = System.nanoTime();
            var owner = codes.countTry(name, clock.instant())
                .filter(counted -> codeHasher.matches(counted.challengeId(), code, counted.hash()));
            if (owner.isPresent()) {
                return new Proved(owner.get(), replacementFor(owner.get(), newPassword));
            }
        }
        sleep(REFUSED_CODE_ANSWER_TIME.minusNanos(System.nanoTime() - started));
        throw codeRefused();
    }

    private static void sleep(Duration time) {
        try {
            Thread.sleep(time);
        } catch (InterruptedException _) {
            Thread.currentThread().interrupt();
        }
    }

    private PasswordHash replacementFor(CountedTry owner, String newPassword) {
        NewPasswordRules.requireAccepted(owner.username(), newPassword);
        if (hasher.matches(newPassword, owner.currentPassword())) {
            throw NewPasswordRules.sameAsCurrent();
        }
        return hasher.encode(newPassword);
    }

    /** One answer for an unknown name, a wrong code and a code that ended. */
    static AccountProblem codeRefused() {
        return new AccountProblem(
            AccountProblem.Kind.CODE_NOT_ACCEPTED,
            "That code isn’t right or no longer works. Use the one in the newest email, or send a new code.");
    }

    private record Proved(CountedTry owner, PasswordHash replacement) {
    }
}
