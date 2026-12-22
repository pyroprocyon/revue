package com.revue.identity.application;

import com.revue.identity.domain.Account;
import com.revue.identity.domain.CodePurpose;
import com.revue.identity.domain.CodeUsage;
import com.revue.identity.domain.EmailAddress;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Keeps recovery addresses and emailed codes. Except where noted, changes run in the caller's transaction. */
public interface RecoveryEmailStore {
    Addresses addresses(UUID accountId);

    /** Makes other requests for a code wait until this transaction ends, so two can't both take the last one. */
    void lockCodeUsage();

    CodeUsage codeUsage(UUID accountId, EmailAddress address, Instant startOfDay);

    void saveVerificationCode(VerificationCode code, String hash, long credentialVersion, Instant now, Instant expiry);

    /**
     * Counts one try against the account's unused verification code, in its own transaction, so a refusal can't undo
     * the count. Returns nothing when no code is waiting, or when it ran out of time or tries.
     */
    Optional<CountedTry> countTry(AccountSession.Identity identity, Instant now);

    /** Uses the code up. Returns false when another request already did, or when a newer code replaced it. */
    boolean useCode(UUID challengeId, Instant now);

    /** Ends every unused code of that kind, whatever credential version it was made for. */
    void endCodes(UUID accountId, CodePurpose purpose, Instant now);

    /** Fails with {@link AccountProblem.Kind#EMAIL_IN_USE} when another account has the address. */
    void saveAddress(Account account, EmailAddress address, Instant now);

    void removeAddress(Account account);

    /** The confirmed address, and the one still waiting for its code. */
    record Addresses(@Nullable EmailAddress verified, @Nullable EmailAddress waiting) {
    }

    /** The code that the try was counted against. */
    record CountedTry(UUID challengeId, String hash, EmailAddress address, boolean last) {
        @Override
        public String toString() {
            return "CountedTry[" + challengeId + "]";
        }
    }
}
