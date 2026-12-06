package com.revue.shared.infrastructure;

import java.time.Duration;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

/** Limits the number of requests that can wait for an active permit. */
public final class BoundedAdmission {
    private final Semaphore active;
    private final Semaphore waiting;
    private final long waitNanos;

    public BoundedAdmission(Semaphore active, int maxWaiting, Duration maxWait) {
        this.active = active;
        this.waiting = new Semaphore(maxWaiting);
        this.waitNanos = maxWait.toNanos();
    }

    public boolean tryAcquire() {
        try {
            if (active.tryAcquire(0, TimeUnit.NANOSECONDS)) {
                return true;
            }
            if (!waiting.tryAcquire()) {
                return false;
            }
            try {
                return active.tryAcquire(waitNanos, TimeUnit.NANOSECONDS);
            } finally {
                waiting.release();
            }
        } catch (InterruptedException _) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    public void release() {
        active.release();
    }
}
