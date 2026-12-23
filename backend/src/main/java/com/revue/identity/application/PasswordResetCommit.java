package com.revue.identity.application;

import com.revue.identity.application.ResetCodeStore.CountedTry;
import com.revue.identity.application.ResetCodeStore.Recipient;
import com.revue.identity.domain.AccountName;
import com.revue.identity.domain.CodePurpose;
import com.revue.identity.domain.CodeUsage;
import com.revue.identity.domain.EmailAddress;
import com.revue.identity.domain.PasswordHash;
import java.time.Clock;
import java.time.Duration;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Makes reset codes and uses them up under the account lock. */
@Service
public class PasswordResetCommit {
    private static final Duration CODE_LIFETIME = Duration.ofMinutes(30);

    private final AccountQueries accounts;
    private final RecoveryEmailStore emails;
    private final ResetCodeStore codes;
    private final PasswordResetStore passwords;
    private final CodeHasher hasher;
    private final Clock clock;

    public PasswordResetCommit(
        AccountQueries accounts,
        RecoveryEmailStore emails,
        ResetCodeStore codes,
        PasswordResetStore passwords,
        CodeHasher hasher,
        Clock clock) {
        this.accounts = accounts;
        this.emails = emails;
        this.codes = codes;
        this.passwords = passwords;
        this.hasher = hasher;
        this.clock = clock;
    }

    /** Checks the account and the limits again, because both can change between the request and its turn to send. */
    @Transactional(timeout = 5)
    public Optional<ResetCode> makeCode(Recipient requested) {
        if (accounts.lock(requested.accountId()).isEmpty()) {
            return Optional.empty();
        }
        emails.lockCodeUsage();
        var now = clock.instant();
        var found = codes.find(AccountName.of(requested.username()), CodeUsage.startOfDay(now), now);
        var recipient = found.recipient();
        if (recipient == null || found.usage().refusalAt(now).isPresent()) {
            return Optional.empty();
        }
        emails.endCodes(recipient.accountId(), CodePurpose.RESET_PASSWORD, now);
        var code = new ResetCode(
            UUID.randomUUID(),
            recipient.accountId(),
            recipient.address(),
            recipient.username(),
            CodeDigits.random());
        codes.save(
            code,
            hasher.hash(code.challengeId(), code.digits()),
            recipient.credentialVersion(),
            now,
            now.plus(CODE_LIFETIME));
        return Optional.of(code);
    }

    @Transactional(timeout = 5)
    public Optional<EmailAddress> savePassword(CountedTry proved, PasswordHash replacement) {
        var replaced = passwords
            .replace(proved.accountId(), proved.credentialVersion(), replacement, PasswordResetStore.ReplacedBy.LEARNER)
            .orElseThrow(PasswordReset::codeRefused);
        if (!emails.useCode(proved.challengeId(), clock.instant())) {
            throw PasswordReset.codeRefused();
        }
        return Optional.ofNullable(replaced.recoveryEmail());
    }
}
