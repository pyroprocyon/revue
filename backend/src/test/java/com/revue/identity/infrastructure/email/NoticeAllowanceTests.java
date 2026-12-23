package com.revue.identity.infrastructure.email;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class NoticeAllowanceTests {
    private final Clock clock = mock(Clock.class);
    private final NoticeAllowance notices = new NoticeAllowance(clock);

    @Test
    void repeatsStopAtFourAndEveryoneTogetherGetsEightAutcDay() {
        when(clock.instant()).thenReturn(Instant.parse("2026-12-22T23:59:59Z"));
        UUID ana = UUID.randomUUID();
        UUID ben = UUID.randomUUID();
        assertThat(taken(ana, 2)).isEqualTo(2);
        assertThat(taken(ben, 4)).isEqualTo(2);
        assertThat(taken(ana, 1)).isZero();
        for (int other = 1; other <= 4; other++) {
            assertThat(taken(UUID.randomUUID(), 4)).isEqualTo(1);
        }
        assertThat(taken(UUID.randomUUID(), 1)).isZero();

        when(clock.instant()).thenReturn(Instant.parse("2026-12-23T00:00:00Z"));

        assertThat(taken(ana, 4)).isEqualTo(3);
    }

    private int taken(UUID account, int requests) {
        int taken = 0;
        for (int request = 0; request < requests; request++) {
            if (notices.take(account)) {
                taken++;
            }
        }
        return taken;
    }
}
