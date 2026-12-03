package com.revue.identity.domain;

import com.revue.RevueApplication;
import com.revue.reviews.domain.ReviewRating;
import java.sql.Connection;
import java.time.Instant;
import org.jspecify.annotations.Nullable;
import org.springframework.security.core.Authentication;

/** Test-only dependencies, deliberately including invalid account-layer examples. */
public final class ArchitectureDomainFixtures {

    /** Domain fixture containing only accepted JDK and nullability types. */
    public record Value(Instant createdAt, @Nullable String label) {
    }

    /** Domain fixture with a forbidden security-framework dependency. */
    public record SecurityLeak(Authentication authentication) {
    }

    /** Domain fixture with a forbidden foreign-domain dependency. */
    public record ForeignDomainLeak(ReviewRating rating) {
    }

    /** Domain fixture with a forbidden JDBC dependency. */
    public record JdbcLeak(Connection connection) {
    }

    /** A domain dependency that would let the model open a file. */
    public record FileLeak(java.io.FileInputStream input) {
    }

    /** A printer opens the named file itself. */
    public static final class FilePrinter {
        static java.io.PrintWriter open(String filename) throws java.io.FileNotFoundException {
            return new java.io.PrintWriter(filename);
        }
    }

    /** Captures the constructor that opens a file by name. */
    public interface FilenamePrinter {
        java.io.PrintWriter open(String filename) throws java.io.FileNotFoundException;

        static FilenamePrinter factory() {
            return java.io.PrintWriter::new;
        }
    }

    /** A stream backed by memory is permitted in the domain. */
    public record InMemory(java.io.ByteArrayInputStream input) {
        static java.util.function.Function<java.io.Writer, java.io.PrintWriter> printer() {
            return java.io.PrintWriter::new;
        }
    }

    /** Module fixture with a forbidden composition-root dependency. */
    public record CompositionRootLeak(RevueApplication application) {
    }
}
