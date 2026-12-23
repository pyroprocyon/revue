package com.revue.identity.application;

import com.revue.identity.domain.AccountName;
import com.revue.identity.domain.EmailAddress;
import com.revue.identity.domain.PasswordHash;
import com.revue.identity.domain.ResetCodeUsage;
import com.revue.identity.domain.Username;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Finds the account that a typed name can recover, and keeps its reset codes. */
public interface ResetCodeStore {
    /** Reads everything in one statement that is the same for every name, so its time doesn't show who was found. */
    Found find(AccountName name, Instant startOfDay, Instant now);

    void save(ResetCode code, String hash, long credentialVersion, Instant now, Instant expiry);

    /**
     * Counts one try against the account's unused reset code, in its own transaction, so a refusal can't undo the
     * count. Returns nothing when nobody has the name, or when no code is left that still works.
     */
    Optional<CountedTry> countTry(AccountName name, Instant now);

    /** Today's codes, and the account when it exists and may get a new password by email. */
    record Found(ResetCodeUsage usage, @Nullable Recipient recipient) {
    }

    /** An account with a verified address that isn't suspended or past its deletion deadline. */
    record Recipient(UUID accountId, long credentialVersion, Username username, EmailAddress address) {
    }

    /** The code that the try was counted against, and the account it can change. */
    record CountedTry(
        UUID challengeId,
        String hash,
        UUID accountId,
        long credentialVersion,
        Username username,
        PasswordHash currentPassword) {
        @Override
        public String toString() {
            return "CountedTry[" + challengeId + "]";
        }
    }
}
