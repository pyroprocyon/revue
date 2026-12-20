package com.revue.identity.infrastructure;

import static java.lang.foreign.ValueLayout.ADDRESS;
import static java.lang.foreign.ValueLayout.JAVA_BYTE;
import static java.lang.foreign.ValueLayout.JAVA_INT;
import static java.lang.foreign.ValueLayout.JAVA_LONG;

import java.lang.foreign.Arena;
import java.lang.foreign.FunctionDescriptor;
import java.lang.foreign.Linker;
import java.lang.foreign.MemoryLayout;
import java.lang.foreign.MemorySegment;
import java.lang.foreign.SymbolLookup;
import java.lang.invoke.MethodHandleProxies;
import java.lang.invoke.VarHandle;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Optional;
import org.jspecify.annotations.Nullable;
import org.springframework.security.crypto.password.PasswordEncoder;

/**
 * Argon2id through libsodium, with the same settings and stored format as Spring's encoder, so either can verify the
 * other's hashes. Under a local copy of the hosted service's 0.15 CPU limit on December 20, 2026, Spring's Java
 * implementation took about 400 ms per password. libsodium took 13 ms, because it can finish inside one CPU quota
 * period, and about 100 ms when other work had already used that period.
 */
final class SodiumPasswordEncoder implements PasswordEncoder {
    /** Alpine 3.24, which the app image uses, has version 26. Ubuntu 24.04 has version 23. */
    private static final List<String> LIBRARY_NAMES = List.of("libsodium.so.26", "libsodium.so.23");
    private static final long ENCODED_BYTES = 128;
    private static final int OUT_OF_MEMORY_ERRNO = 12;
    private static final MemoryLayout CALL_STATE = Linker.Option.captureStateLayout();
    private static final VarHandle ERRNO = CALL_STATE.varHandle(MemoryLayout.PathElement.groupElement("errno"));

    private final Hash hash;
    private final Verify verify;
    private final long iterations;
    private final long memoryBytes;

    private SodiumPasswordEncoder(SymbolLookup sodium, int memoryKib, int iterations) {
        hash = function(
            Hash.class,
            sodium,
            "crypto_pwhash_str",
            FunctionDescriptor.of(JAVA_INT, ADDRESS, ADDRESS, JAVA_LONG, JAVA_LONG, JAVA_LONG));
        verify = function(
            Verify.class,
            sodium,
            "crypto_pwhash_str_verify",
            FunctionDescriptor.of(JAVA_INT, ADDRESS, ADDRESS, JAVA_LONG),
            Linker.Option.captureCallState("errno"));
        this.iterations = iterations;
        memoryBytes = memoryKib * 1024L;
        var initialize = function(Initialize.class, sodium, "sodium_init", FunctionDescriptor.of(JAVA_INT));
        if (initialize.call() < 0) {
            throw new IllegalStateException("libsodium could not start");
        }
    }

    /** Returns no encoder on a machine without libsodium. */
    static Optional<PasswordEncoder> load(int memoryKib, int iterations) {
        return LIBRARY_NAMES.stream()
            .flatMap(name -> library(name).stream())
            .findFirst()
            .map(sodium -> new SodiumPasswordEncoder(sodium, memoryKib, iterations));
    }

    @Override
    public @Nullable String encode(@Nullable CharSequence password) {
        if (password == null) {
            return null;
        }
        try (var memory = Arena.ofConfined()) {
            var encoded = memory.allocate(ENCODED_BYTES);
            var bytes = utf8(memory, password);
            int result = hash.call(encoded, bytes, bytes.byteSize(), iterations, memoryBytes);
            if (result != 0) {
                throw new IllegalStateException("libsodium could not hash a password");
            }
            return encoded.getString(0);
        }
    }

    @Override
    public boolean matches(@Nullable CharSequence password, @Nullable String encodedPassword) {
        if (password == null || encodedPassword == null || encodedPassword.length() >= ENCODED_BYTES) {
            return false;
        }
        try (var memory = Arena.ofConfined()) {
            var encoded = memory.allocate(ENCODED_BYTES);
            encoded.setString(0, encodedPassword);
            var bytes = utf8(memory, password);
            var state = memory.allocate(CALL_STATE);
            int result = verify.call(state, encoded, bytes, bytes.byteSize());
            if (result != 0 && (int) ERRNO.get(state, 0L) == OUT_OF_MEMORY_ERRNO) {
                throw new IllegalStateException("libsodium had no memory to check a password");
            }
            return result == 0;
        }
    }

    private static Optional<SymbolLookup> library(String name) {
        try {
            return Optional.of(SymbolLookup.libraryLookup(name, Arena.global()));
        } catch (IllegalArgumentException _) {
            return Optional.empty();
        }
    }

    private static <T> T function(
        Class<T> type,
        SymbolLookup library,
        String name,
        FunctionDescriptor signature,
        Linker.Option... options) {
        var handle = Linker.nativeLinker().downcallHandle(library.findOrThrow(name), signature, options);
        return MethodHandleProxies.asInterfaceInstance(type, handle);
    }

    private static MemorySegment utf8(Arena memory, CharSequence password) {
        return memory.allocateFrom(JAVA_BYTE, password.toString().getBytes(StandardCharsets.UTF_8));
    }

    /** Java's method-handle proxies accept only public interfaces. */
    @FunctionalInterface
    public interface Initialize {
        int call();
    }

    /** Writes a new encoded hash into {@code encoded}. */
    @FunctionalInterface
    public interface Hash {
        int call(MemorySegment encoded, MemorySegment password, long passwordBytes, long iterations, long memoryBytes);
    }

    /** Returns zero for the right password. After a failed allocation, {@code callState} holds its error number. */
    @FunctionalInterface
    public interface Verify {
        int call(MemorySegment callState, MemorySegment encoded, MemorySegment password, long passwordBytes);
    }
}
