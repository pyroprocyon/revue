package com.revue.identity.infrastructure;

import com.revue.identity.application.PasswordHasher;
import com.revue.identity.domain.PasswordHash;
import java.util.Objects;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

/** Encodes passwords with Argon2id and handles missing accounts with a dummy hash. */
@Component
public class ArgonPasswordHasher implements PasswordHasher {
    private static final String PREFIX = "{argon2id}";
    private static final int MEMORY_KIB = 19456;
    private static final int ITERATIONS = 2;

    private final PasswordEncoder encoder;
    private final String dummy;

    /** The app image requires libsodium, because a silent fallback there would bring back slow sign-ins. */
    ArgonPasswordHasher(@Value("${revue.password-hasher.native-required:false}") boolean nativeRequired) {
        encoder = SodiumPasswordEncoder.load(MEMORY_KIB, ITERATIONS).orElseGet(() -> {
            if (nativeRequired) {
                throw new IllegalStateException("libsodium is missing from this machine");
            }
            return new Argon2PasswordEncoder(16, 32, 1, MEMORY_KIB, ITERATIONS);
        });
        dummy = Objects.requireNonNull(encoder.encode(UUID.randomUUID().toString()));
    }

    @Override
    public PasswordHash encode(String password) {
        return new PasswordHash(PREFIX + encoder.encode(password));
    }

    @Override
    public boolean matches(String password, @Nullable PasswordHash hash) {
        if (hash != null && !hash.value().startsWith(PREFIX)) {
            encoder.matches(password, dummy);
            return false;
        }
        return encoder.matches(password, hash == null ? dummy : hash.value().substring(PREFIX.length()))
            && hash != null;
    }
}
