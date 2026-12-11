package com.revue.content.presentation;

import java.util.Optional;
import java.util.concurrent.Semaphore;
import java.util.function.Supplier;
import org.springframework.dao.DataAccessResourceFailureException;

/** A public catalog read that returns nothing, without waiting, while the permits are taken or the database sleeps. */
final class PublicCatalogRead {
    private PublicCatalogRead() {
    }

    static <T> Optional<T> attempt(Semaphore permits, Supplier<T> read) {
        if (!permits.tryAcquire()) {
            return Optional.empty();
        }
        try {
            return Optional.of(read.get());
        } catch (DataAccessResourceFailureException _) {
            // The app still opens and reads the catalog again after the database wakes up.
            return Optional.empty();
        } finally {
            permits.release();
        }
    }
}
