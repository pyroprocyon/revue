package com.revue.shared.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import java.time.Duration;
import java.util.concurrent.FutureTask;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;

class BoundedAdmissionTests {
    @Test
    void fullWaitingRoomRejectsOverflowAndInterruptionFreesSpace() throws Exception {
        var admission = new BoundedAdmission(new Semaphore(1, true), 1, Duration.ofSeconds(3));
        assertThat(admission.tryAcquire()).isTrue();
        var waiting = new FutureTask<>(() -> !admission.tryAcquire() && Thread.currentThread().isInterrupted());
        Thread waiter = Thread.startVirtualThread(waiting);
        try {
            awaitWaiting(waiter);
            var overflow = new FutureTask<>(admission::tryAcquire);
            Thread.startVirtualThread(overflow);
            assertThat(overflow.get(1, TimeUnit.SECONDS)).isFalse();
        } finally {
            waiter.interrupt();
        }
        assertThat(waiting.get(1, TimeUnit.SECONDS)).isTrue();

        var next = new FutureTask<>(admission::tryAcquire);
        Thread nextWaiter = Thread.startVirtualThread(next);
        try {
            awaitWaiting(nextWaiter);
        } finally {
            admission.release();
        }
        assertThat(next.get(1, TimeUnit.SECONDS)).isTrue();
        admission.release();
    }

    private static void awaitWaiting(Thread waiter) {
        await().pollInterval(Duration.ofMillis(5))
            .atMost(Duration.ofSeconds(1))
            .until(() -> waiter.getState() == Thread.State.TIMED_WAITING);
    }
}
