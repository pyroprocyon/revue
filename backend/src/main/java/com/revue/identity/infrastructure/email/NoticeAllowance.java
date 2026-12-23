package com.revue.identity.infrastructure.email;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Limits notices, so one learner changing the password over and over can't use up Resend's 100 emails a day. Every
 * restart starts the count again. With one restart and the 80 codes a day, that is 96 emails. Repeated notices to one
 * account stop earlier, so a few accounts can't leave another learner's change unreported.
 */
final class NoticeAllowance {
    private static final int NOTICES_A_DAY = 8;
    private static final int NOTICES_A_DAY_BEFORE_REPEATS_STOP = 4;
    private static final int NOTICES_A_DAY_EACH = 3;

    private final Clock clock;
    private final Map<UUID, Integer> takenByAccount = new HashMap<>();
    private LocalDate day = LocalDate.MIN;
    private int taken;

    NoticeAllowance(Clock clock) {
        this.clock = clock;
    }

    synchronized boolean take(UUID accountId) {
        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        if (!today.equals(day)) {
            day = today;
            taken = 0;
            takenByAccount.clear();
        }
        int takenByThisAccount = takenByAccount.getOrDefault(accountId, 0);
        int dailyLimit = takenByThisAccount == 0 ? NOTICES_A_DAY : NOTICES_A_DAY_BEFORE_REPEATS_STOP;
        if (taken >= dailyLimit || takenByThisAccount >= NOTICES_A_DAY_EACH) {
            return false;
        }
        taken++;
        takenByAccount.put(accountId, takenByThisAccount + 1);
        return true;
    }
}
