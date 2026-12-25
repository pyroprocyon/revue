package com.revue.identity.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.identity.EmailTestConfiguration.AdjustableClock;
import com.revue.identity.infrastructure.ClientNetwork.Network;
import com.revue.identity.infrastructure.NetworkAttempts.CountedTries;
import com.revue.identity.infrastructure.NetworkAttempts.Window;
import java.time.Duration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

@ExtendWith(OutputCaptureExtension.class)
class NetworkAttemptsTests {
    private static final String FULL = "New networks are not counted";
    private static final Network CLASSROOM = new Network("classroom");

    private final AdjustableClock clock = new AdjustableClock();
    private final NetworkAttempts attempts = new NetworkAttempts(clock);

    @BeforeEach
    void startAwindow() {
        clock.startNextDayAtTenUtc();
    }

    @Test
    void whenFullItKeepsCountingKnownNetworksAndSkipsNewOnes(CapturedOutput output) {
        for (int network = 1; network <= 10_000; network++) {
            assertThat(attempts.count(signInWindow("network-" + network))).isEqualTo(1);
        }
        assertThat(output.getAll()).doesNotContain(FULL);

        assertThat(attempts.count(signInWindow("one too many"))).isZero();
        assertThat(attempts.count(signInWindow("another"))).isZero();
        assertThat(attempts.counted(signInWindow("one too many"))).isZero();
        assertThat(attempts.count(signInWindow("network-1"))).isEqualTo(2);
        assertThat(output.getAll()).containsOnlyOnce(FULL);

        clock.advance(Duration.ofMinutes(10));
        assertThat(attempts.count(signInWindow("one too many"))).as("the ended windows made room").isEqualTo(1);
    }

    @Test
    void namesNeverTakeTheRoomOfNetworks(CapturedOutput output) {
        for (int name = 1; name <= 10_000; name++) {
            attempts.count(nameWindow("name-" + name));
        }

        assertThat(attempts.count(nameWindow("one too many"))).isZero();
        assertThat(attempts.count(signInWindow("network-1"))).isEqualTo(1);
        assertThat(output.getAll()).containsOnlyOnce("New names are not counted").doesNotContain(FULL);
    }

    @Test
    void hourlyCleanupRemovesOnlyEndedWindows() {
        Window tenMinutes = signInWindow("network");
        Window name = nameWindow("ana");
        Window day = attempts.currentWindow(new CountedTries(CLASSROOM, NetworkLimit.SIGNUP_DAY, null));
        attempts.count(tenMinutes);
        attempts.count(name);
        attempts.count(day);
        clock.advance(Duration.ofHours(1));
        assertThat(attempts.counted(tenMinutes)).as("nothing removed it yet").isEqualTo(1);

        attempts.removeEnded();

        assertThat(attempts.counted(tenMinutes)).isZero();
        assertThat(attempts.counted(name)).isZero();
        assertThat(attempts.counted(day)).isEqualTo(1);
    }

    private Window signInWindow(String network) {
        return attempts.currentWindow(new CountedTries(new Network(network), NetworkLimit.SIGN_IN, null));
    }

    private Window nameWindow(String name) {
        return attempts.currentWindow(new CountedTries(CLASSROOM, NetworkLimit.SIGN_IN_NAME, name));
    }
}
